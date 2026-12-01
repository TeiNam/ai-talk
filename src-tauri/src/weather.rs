//! 위치 검색과 날씨. 둘 다 Open-Meteo(무료, 키 없음)를 쓴다.
//!
//! 날씨는 AI 지시문에 한 줄로 넣어 캐릭터가 대화에 자연스럽게 쓰게 한다.
//! 매 답변마다 묻지 않도록 30분 동안 기억한다.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Deserialize;

use crate::settings::Place;

const GEOCODING_URL: &str = "https://geocoding-api.open-meteo.com/v1/search";
const FORECAST_URL: &str = "https://api.open-meteo.com/v1/forecast";
const MAX_RESULTS: &str = "5";
const MAX_QUERY_CHARS: usize = 100;
const CACHE_TTL: Duration = Duration::from_secs(30 * 60);
/// 날씨가 늦어도 답변은 기다리게 하지 않는다. 넘으면 날씨 없이 답한다.
const WEATHER_TIMEOUT: Duration = Duration::from_secs(4);

#[derive(Deserialize)]
struct GeocodingResponse {
    #[serde(default)]
    results: Vec<GeocodingResult>,
}

#[derive(Deserialize)]
struct GeocodingResult {
    name: String,
    latitude: f64,
    longitude: f64,
    #[serde(default)]
    admin1: Option<String>,
    #[serde(default)]
    country: Option<String>,
}

/// "강남구, 서울특별시, 대한민국"처럼 이름을 잇는다. 같은 이름이 겹치면 한 번만 쓴다.
fn place_name(result: &GeocodingResult) -> String {
    let mut parts: Vec<&str> = vec![result.name.as_str()];
    for part in [result.admin1.as_deref(), result.country.as_deref()]
        .into_iter()
        .flatten()
    {
        if !part.is_empty() && !parts.contains(&part) {
            parts.push(part);
        }
    }
    parts.join(", ")
}

/// 도시 이름으로 위치 후보를 찾는다.
#[tauri::command]
pub async fn search_places(query: String) -> Result<Vec<Place>, String> {
    let query = query.trim();
    if query.is_empty()
        || query.chars().count() > MAX_QUERY_CHARS
        || query.chars().any(char::is_control)
    {
        return Err("찾을 도시 이름을 입력하세요".to_string());
    }
    let url = reqwest::Url::parse_with_params(
        GEOCODING_URL,
        [
            ("name", query),
            ("count", MAX_RESULTS),
            ("language", "ko"),
            ("format", "json"),
        ],
    )
    .map_err(|_| "위치 검색 주소를 만들 수 없습니다".to_string())?;
    let response: GeocodingResponse = reqwest::Client::new()
        .get(url)
        .timeout(WEATHER_TIMEOUT)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| format!("위치를 찾지 못했습니다: {}", e.without_url()))?
        .json()
        .await
        .map_err(|_| "위치 검색 응답을 읽을 수 없습니다".to_string())?;
    Ok(response
        .results
        .iter()
        .map(|result| Place {
            name: place_name(result),
            latitude: result.latitude,
            longitude: result.longitude,
        })
        .collect())
}

#[derive(Deserialize)]
struct Forecast {
    current: Current,
    daily: Daily,
}

#[derive(Deserialize)]
struct Current {
    temperature_2m: f64,
    apparent_temperature: f64,
    weather_code: u8,
    wind_speed_10m: f64,
}

#[derive(Deserialize)]
struct Daily {
    temperature_2m_max: Vec<Option<f64>>,
    temperature_2m_min: Vec<Option<f64>>,
    precipitation_probability_max: Vec<Option<f64>>,
}

/// WMO 날씨 코드(Open-Meteo가 쓴다)를 영어 설명으로. 지시문이 영어라 영어로 둔다.
fn describe(code: u8) -> &'static str {
    match code {
        0 => "clear sky",
        1 => "mainly clear",
        2 => "partly cloudy",
        3 => "overcast",
        45 | 48 => "foggy",
        51..=55 => "drizzle",
        56 | 57 => "freezing drizzle",
        61 => "light rain",
        63 => "rain",
        65 => "heavy rain",
        66 | 67 => "freezing rain",
        71 => "light snow",
        73 => "snow",
        75 => "heavy snow",
        77 => "snow grains",
        80..=82 => "rain showers",
        85 | 86 => "snow showers",
        95 => "thunderstorm",
        96 | 99 => "thunderstorm with hail",
        _ => "unknown weather",
    }
}

/// 지시문에 넣을 한 줄.
fn weather_line(place: &Place, forecast: &Forecast) -> String {
    let current = &forecast.current;
    let first = |values: &[Option<f64>]| values.first().copied().flatten();
    let today = match (
        first(&forecast.daily.temperature_2m_min),
        first(&forecast.daily.temperature_2m_max),
    ) {
        (Some(min), Some(max)) => format!(", today {min:.0} to {max:.0}°C"),
        _ => String::new(),
    };
    let rain = first(&forecast.daily.precipitation_probability_max)
        .map(|chance| format!(", {chance:.0}% chance of rain or snow today"))
        .unwrap_or_default();
    format!(
        "Background only, not a topic to raise: current weather where the user is ({}): {}, {:.0}°C \
         (feels like {:.0}°C), wind {:.0} km/h{today}{rain}. Do not bring up the weather on your own. \
         Use it only if the user mentions the weather or plans where it clearly matters (going out, what to wear), \
         and never recite these numbers.",
        place.name,
        describe(current.weather_code),
        current.temperature_2m,
        current.apparent_temperature,
        current.wind_speed_10m,
    )
}

async fn fetch_forecast(place: &Place) -> Result<Forecast, String> {
    let url = reqwest::Url::parse_with_params(
        FORECAST_URL,
        [
            ("latitude", place.latitude.to_string()),
            ("longitude", place.longitude.to_string()),
            (
                "current",
                "temperature_2m,apparent_temperature,weather_code,wind_speed_10m".to_string(),
            ),
            (
                "daily",
                "temperature_2m_max,temperature_2m_min,precipitation_probability_max".to_string(),
            ),
            ("timezone", "auto".to_string()),
            ("forecast_days", "1".to_string()),
        ],
    )
    .map_err(|_| "날씨 주소를 만들 수 없습니다".to_string())?;
    reqwest::Client::new()
        .get(url)
        .timeout(WEATHER_TIMEOUT)
        .send()
        .await
        .and_then(reqwest::Response::error_for_status)
        .map_err(|e| e.without_url().to_string())?
        .json()
        .await
        .map_err(|_| "날씨 응답을 읽을 수 없습니다".to_string())
}

/// 마지막으로 받은 날씨. 위치가 바뀌거나 30분이 지나면 새로 받는다.
static CACHE: Mutex<Option<(Instant, String, String)>> = Mutex::new(None);

fn cache_key(place: &Place) -> String {
    format!("{:.3},{:.3}", place.latitude, place.longitude)
}

/// 위치의 날씨 한 줄. 받지 못하면 None이고 답변은 날씨 없이 이어진다.
pub async fn current_weather(place: &Place) -> Option<String> {
    let key = cache_key(place);
    if let Ok(cache) = CACHE.lock()
        && let Some((at, cached_key, line)) = cache.as_ref()
        && *cached_key == key
        && at.elapsed() < CACHE_TTL
    {
        return Some(line.clone());
    }
    match fetch_forecast(place).await {
        Ok(forecast) => {
            let line = weather_line(place, &forecast);
            if let Ok(mut cache) = CACHE.lock() {
                *cache = Some((Instant::now(), key, line.clone()));
            }
            Some(line)
        }
        Err(e) => {
            eprintln!("날씨를 받지 못했습니다: {e}");
            None
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn place_names_join_without_repeats() {
        let seoul = GeocodingResult {
            name: "서울".into(),
            latitude: 37.57,
            longitude: 126.98,
            admin1: Some("서울".into()),
            country: Some("대한민국".into()),
        };
        assert_eq!(place_name(&seoul), "서울, 대한민국");
    }

    #[test]
    fn weather_line_reads_naturally() {
        let forecast = Forecast {
            current: Current {
                temperature_2m: 2.6,
                apparent_temperature: -1.2,
                weather_code: 71,
                wind_speed_10m: 11.4,
            },
            daily: Daily {
                temperature_2m_max: vec![Some(4.0)],
                temperature_2m_min: vec![Some(-3.0)],
                precipitation_probability_max: vec![Some(60.0)],
            },
        };
        let place = Place {
            name: "서울, 대한민국".into(),
            latitude: 37.57,
            longitude: 126.98,
        };
        let line = weather_line(&place, &forecast);
        assert!(line.contains("(서울, 대한민국): light snow, 3°C (feels like -1°C)"));
        assert!(line.contains("today -3 to 4°C"));
        assert!(line.contains("60% chance"));
        // 날씨는 배경 정보다. 캐릭터가 먼저 꺼내지 않게 한다.
        assert!(line.contains("Do not bring up the weather on your own"));
    }

    #[test]
    fn unknown_codes_do_not_break_the_line() {
        assert_eq!(describe(200), "unknown weather");
        assert_eq!(describe(0), "clear sky");
    }
}
