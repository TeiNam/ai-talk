/** 이보다 옅은 점은 가장자리 번짐으로 보고 세지 않는다. */
const OPAQUE_ALPHA = 64;
/** 머리 위치를 잴 때 캔버스를 줄여 그리는 크기. 한 줄이 화면의 3~4px쯤 된다. */
const SAMPLE_WIDTH = 120;
const SAMPLE_HEIGHT = 160;

/** RGBA 그림에서 위에서부터 처음으로 불투명한 점이 있는 줄. 없으면 height. */
export function firstOpaqueRow(rgba: Uint8ClampedArray, width: number, height: number): number {
  for (let row = 0; row < height; row += 1) {
    for (let column = 0; column < width; column += 1) {
      if ((rgba[(row * width + column) * 4 + 3] ?? 0) >= OPAQUE_ALPHA) return row;
    }
  }
  return height;
}

/**
 * 캔버스에 그려진 캐릭터의 머리 위 빈 자리(화면 px). 캐릭터마다 다르므로 그려진 그림에서 직접 잰다.
 * 잴 수 없으면 0(빈 자리가 없다고 보고 말풍선이 그림을 가리지 않게 한다).
 */
export function headroomOf(canvas: HTMLCanvasElement): number {
  const sample = document.createElement('canvas');
  sample.width = SAMPLE_WIDTH;
  sample.height = SAMPLE_HEIGHT;
  const context = sample.getContext('2d');
  if (!context) return 0;
  context.drawImage(canvas, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  const { data } = context.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  const row = firstOpaqueRow(data, SAMPLE_WIDTH, SAMPLE_HEIGHT);
  // 그림이 아직 안 그려졌으면(전부 투명) 빈 자리가 없다고 본다.
  return row === SAMPLE_HEIGHT ? 0 : (row / SAMPLE_HEIGHT) * canvas.offsetHeight;
}
