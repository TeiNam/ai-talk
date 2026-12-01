//! 밖으로 나가는 HTTP 요청의 공통 설정.

use std::sync::OnceLock;
use std::time::Duration;

const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
/// 응답이 이만큼 조용하면 멈춘 것으로 본다. 전체 시간이 아니라 조각 사이의 간격이다.
const READ_TIMEOUT: Duration = Duration::from_secs(30);
/// WebSocket 연결에 쓰는 한도.
pub const SOCKET_CONNECT_TIMEOUT: Duration = CONNECT_TIMEOUT;

/// 서버가 응답하지 않을 때 끝없이 기다리지 않는 클라이언트.
/// 하나를 같이 써서 서버와 맺은 연결을 다시 쓴다. 임시 키처럼 자주 하는 요청이 매번 보안 연결을 새로 맺지 않는다.
pub fn client() -> reqwest::Client {
    static CLIENT: OnceLock<reqwest::Client> = OnceLock::new();
    CLIENT
        .get_or_init(|| {
            reqwest::Client::builder()
                .connect_timeout(CONNECT_TIMEOUT)
                .read_timeout(READ_TIMEOUT)
                .build()
                // 설정을 못 만들 일은 없지만, 그래도 요청은 보낼 수 있게 기본 클라이언트로 물러난다.
                .unwrap_or_else(|_| reqwest::Client::new())
        })
        .clone()
}
