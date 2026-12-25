import { expect, test } from 'vitest';
import { voiceProviderInfo } from './providers';
import { clipDurationProblem, clipFileProblem, clipUploadName, uploadedVoiceLabel, voiceUploadName } from './voice-clip';

const soniox = voiceProviderInfo('soniox');
const grok = voiceProviderInfo('grok');

test('음성 파일만 받고 프로바이더별 크기 한도를 지킨다', () => {
  expect(clipFileProblem({ name: '마린 목소리.WAV', size: 1_000 }, soniox)).toBeNull();
  expect(clipFileProblem({ name: 'a.exe', size: 1_000 }, soniox)).toContain('음성 파일만');
  expect(clipFileProblem({ name: 'a.wav', size: 0 }, soniox)).toBe('빈 파일입니다.');
  const fifteenMb = 15 * 1024 * 1024;
  expect(clipFileProblem({ name: 'a.wav', size: fifteenMb }, soniox)).toContain('10MB');
  expect(clipFileProblem({ name: 'a.wav', size: fifteenMb }, grok)).toBeNull();
});

test('녹음 길이 한도는 프로바이더마다 다르다', () => {
  expect(clipDurationProblem(19.5, soniox)).toBeNull();
  expect(clipDurationProblem(30, soniox)).toContain('20초');
  expect(clipDurationProblem(30, grok)).toBeNull();
});

test('올릴 파일 이름은 ASCII로 만든다', () => {
  expect(clipUploadName('마린 목소리.MP3')).toBe('reference.mp3');
});

test('올릴 때 붙인 이름을 목록에서 알아볼 수 있다', () => {
  const name = voiceUploadName('마린', 'marin.mp3', '1a2b');
  expect(name).toBe('마린 · marin.mp3 #1a2b');
  expect(uploadedVoiceLabel(name)).toBe('마린 · marin.mp3');
  expect(voiceUploadName('마린', 'a'.repeat(300), '1a2b').length).toBeLessThanOrEqual(128);
});

test('예전에 임의로 붙인 이름과 빈 이름은 이름 없는 목소리로 보인다', () => {
  expect(uploadedVoiceLabel('talk-with-ai-584cd07f-2eb3-4b8b-aa43-315519a8391f')).toBe('이름 없는 목소리');
  expect(uploadedVoiceLabel('')).toBe('이름 없는 목소리');
});
