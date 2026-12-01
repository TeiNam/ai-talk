import { listen } from '@tauri-apps/api/event';
import { collectAssist, translateTarget } from './assist';
import {
  deleteConversation, errorMessage, listConversations, readConversation, readReview, reportError, saveReview,
  type ConversationSummary, type HistoryLine,
} from './backend';
import { isFuriganaOn, renderRuby, rubySegments } from './furigana';
import { CONVERSATIONS_CHANGED, CURRENT_SESSION_KEY } from './history-events';
import { mainLanguage, reviewInput, sessionLabel } from './history-model';
import { renderMarkdown } from './markdown';

const element = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} 요소가 없습니다`);
  return found as T;
};

const dom = {
  list: element<HTMLUListElement>('session-list'),
  refresh: element<HTMLButtonElement>('refresh'),
  empty: element<HTMLParagraphElement>('empty'),
  placeholder: element<HTMLParagraphElement>('placeholder'),
  conversation: element<HTMLElement>('conversation'),
  title: element<HTMLHeadingElement>('title'),
  messages: element<HTMLOListElement>('messages'),
  reviewButton: element<HTMLButtonElement>('review-button'),
  deleteButton: element<HTMLButtonElement>('delete-button'),
  reviewState: element<HTMLParagraphElement>('review-state'),
  review: element<HTMLDivElement>('review'),
  message: element<HTMLParagraphElement>('message'),
};

// 고른 대화와 그 내용. 평가는 고른 대화가 바뀌면 결과를 버린다.
let selected: string | null = null;
let lines: HistoryLine[] = [];
let reviewing: string | null = null;

const say = (text: string, isError = false) => {
  dom.message.textContent = text;
  dom.message.classList.toggle('error', isError);
};

const failed = (context: string, error: unknown) => {
  reportError(context, error);
  say(`${context}: ${errorMessage(error)}`, true);
};

const currentSession = () => localStorage.getItem(CURRENT_SESSION_KEY);

const sessionItem = (summary: ConversationSummary): HTMLLIElement => {
  const item = document.createElement('li');
  const button = Object.assign(document.createElement('button'), { type: 'button', className: 'session' });
  button.setAttribute('aria-current', String(summary.session === selected));
  const date = Object.assign(document.createElement('span'), { className: 'session-date', textContent: sessionLabel(summary.session) });
  if (summary.session === currentSession()) date.append(Object.assign(document.createElement('span'), { className: 'badge', textContent: '진행 중' }));
  if (summary.hasReview) date.append(Object.assign(document.createElement('span'), { className: 'badge reviewed', textContent: '평가됨' }));
  const preview = Object.assign(document.createElement('span'), {
    className: 'session-preview',
    textContent: `${summary.preview} · ${summary.lineCount}줄`,
  });
  button.append(date, preview);
  button.addEventListener('click', () => void select(summary.session));
  item.append(button);
  return item;
};

const showList = async () => {
  const summaries = await listConversations();
  dom.list.replaceChildren(...summaries.map(sessionItem));
  dom.empty.hidden = summaries.length > 0;
};

/**
 * 말풍선 글. 일본어 줄은 설정에서 후리가나를 켰으면 한자에 읽기를 붙인다.
 * 읽기가 아직 안 왔으면 글자만 먼저 보이고, 오면 그 말풍선만 다시 그린다.
 */
const fillBubble = (bubble: HTMLElement, line: HistoryLine) => {
  const draw = () => {
    const segments = line.language === 'ja' && isFuriganaOn() ? rubySegments(line.text, draw) : null;
    if (segments) renderRuby(bubble, segments);
    else bubble.textContent = line.text;
  };
  draw();
};

const showMessages = () => {
  dom.messages.replaceChildren(...lines.map(line => {
    const item = document.createElement('li');
    item.classList.toggle('user', line.isUser);
    const speaker = Object.assign(document.createElement('span'), { className: 'speaker', textContent: `${line.speaker} · ${line.time}` });
    const bubble = Object.assign(document.createElement('span'), { className: 'bubble' });
    fillBubble(bubble, line);
    item.append(speaker, bubble);
    return item;
  }));
};

const showReview = (review: string | null) => {
  if (review) renderMarkdown(dom.review, review);
  else dom.review.replaceChildren();
  dom.reviewButton.textContent = review ? '다시 평가하기' : '평가하기';
  dom.reviewState.hidden = Boolean(review);
};

const resetDelete = () => {
  delete dom.deleteButton.dataset.confirm;
  dom.deleteButton.textContent = '삭제';
};

const select = async (session: string) => {
  selected = session;
  resetDelete();
  try {
    const [read] = await Promise.all([readConversation(session), showList()]);
    if (selected !== session) return; // 그사이 다른 대화를 골랐다. 늦게 온 내용으로 덮어쓰지 않는다.
    lines = read;
    dom.placeholder.hidden = true;
    dom.conversation.hidden = false;
    dom.title.textContent = sessionLabel(session);
    showMessages();
    if (reviewing !== session) {
      const saved = await readReview(session);
      if (selected !== session) return;
      showReview(saved);
    }
    say('');
  } catch (error) {
    failed('대화를 읽지 못했습니다', error);
  }
};

/** 고른 대화에서 사용자 말을 AI가 평가해 고칠 점을 정리하고, 끝나면 저장한다. */
const review = () => {
  const session = selected;
  if (!session || !lines.some(line => line.isUser)) {
    say('평가할 내 말이 없습니다.', true);
    return;
  }
  reviewing = session;
  dom.reviewButton.disabled = true;
  dom.reviewState.hidden = false;
  dom.reviewState.textContent = '평가하는 중… 대화가 길면 조금 걸립니다.';
  dom.review.replaceChildren();
  const finish = () => {
    reviewing = null;
    dom.reviewButton.disabled = false;
  };
  collectAssist('review', mainLanguage(lines), translateTarget(), reviewInput(lines), {
    onText: text => {
      if (selected === session) renderMarkdown(dom.review, text);
    },
    onDone: text => {
      finish();
      saveReview(session, text)
        .then(() => {
          if (selected === session) showReview(text);
          say('평가를 저장했습니다.');
          return showList();
        })
        .catch((error: unknown) => failed('평가를 저장하지 못했습니다', error));
    },
    onError: message => {
      finish();
      dom.reviewState.textContent = '';
      failed('평가하지 못했습니다', message);
    },
  });
};

dom.reviewButton.addEventListener('click', review);

// 삭제는 두 번 눌러야 한다. 첫 번째 누름은 확인 상태로만 바꾼다.
dom.deleteButton.addEventListener('click', () => {
  const session = selected;
  if (!session) return;
  if (dom.deleteButton.dataset.confirm !== 'true') {
    dom.deleteButton.dataset.confirm = 'true';
    dom.deleteButton.textContent = '한 번 더 누르면 삭제';
    return;
  }
  resetDelete();
  deleteConversation(session)
    .then(() => {
      selected = null;
      lines = [];
      dom.conversation.hidden = true;
      dom.placeholder.hidden = false;
      say('대화를 지웠습니다.');
      return showList();
    })
    .catch((error: unknown) => failed('대화를 지우지 못했습니다', error));
});
dom.deleteButton.addEventListener('blur', resetDelete);
dom.refresh.addEventListener('click', () => {
  showList().catch((error: unknown) => failed('목록을 읽지 못했습니다', error));
});

// 대화 창에서 말이 기록되거나 새 대화가 시작되면 목록과, 보고 있는 진행 중 대화를 새로 읽는다.
listen(CONVERSATIONS_CHANGED, () => {
  if (selected && selected === currentSession() && reviewing !== selected) void select(selected);
  else showList().catch((error: unknown) => reportError('목록을 다시 읽지 못했습니다', error));
}).catch((error: unknown) => reportError('대화 목록 알림 연결 실패', error));

showList().catch((error: unknown) => failed('목록을 읽지 못했습니다', error));
