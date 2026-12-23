/**
 * 오른쪽 패널의 AI 대화(`docs/specs/ai-chat.md`). 모델 서버는 가로챈 요청으로
 * 흉내 내고, 적용한 결과는 명령 기록과 OPFS 파일로 본다.
 */
import { expect, test, type Page, type Request } from '@playwright/test';
import {
  claudeReply,
  compatibleReply,
  type FakeCall,
} from '../src/testing/llm';
import { openArea, openExample } from './support/canvas';
import { EXAMPLE } from './support/example';
import { opfsTexts } from './support/files';
import { idleState, whenIdle } from './support/idle';
import { logMark, logSince } from './support/log';

const CLAUDE = 'https://api.anthropic.com/**';
const LOCAL = 'http://localhost:11434/**';

const MEMO: FakeCall = {
  id: 'c1',
  name: 'create_entity',
  input: {
    id: 'memo',
    name: '메모',
    physical: { name: 'MEMO' },
    subjectArea: 'sales',
    attributes: [
      {
        id: 'memo_no',
        name: '메모번호',
        dataType: { base: 'integer' },
        primaryKey: true,
      },
    ],
  },
};

/** Answers the requests to `url` with event streams in turn; gives the requests. */
async function serve(page: Page, url: string, replies: string[]) {
  const requests: Request[] = [];
  await page.route(url, async (route) => {
    const headers = {
      'access-control-allow-origin': '*',
      'access-control-allow-headers': '*, authorization',
    };
    if (route.request().method() === 'OPTIONS') {
      return route.fulfill({ status: 204, headers });
    }
    requests.push(route.request());
    await route.fulfill({
      status: 200,
      headers: { ...headers, 'content-type': 'text/event-stream' },
      body: replies.shift() ?? '',
    });
  });
  return requests;
}

async function openChat(page: Page): Promise<void> {
  await openExample(page);
  await openArea(page, 'sales');
  await page.getByTestId('panel-tab-chat').click();
  await expect(page.getByTestId('chat-settings')).toBeVisible();
}

async function useLocal(page: Page): Promise<void> {
  await page.getByTestId('chat-provider-compatible').click();
  await page.getByTestId('chat-field-model').fill('test-model');
  await page.getByTestId('chat-settings-save').click();
  await expect(page.getByTestId('chat')).toBeVisible();
}

async function say(page: Page, text: string): Promise<void> {
  await page.getByTestId('chat-input').fill(text);
  await page.getByTestId('chat-input').press('Enter');
}

const canUndo = async (page: Page) =>
  ((await idleState(page)) as unknown as { edit: { canUndo: boolean } }).edit
    .canUndo;

test.describe('AI 대화', () => {
  test('Claude: a proposal changes nothing until applied, is written when applied, and undone in one step', async ({
    page,
  }) => {
    const requests = await serve(page, CLAUDE, [
      claudeReply('메모 테이블을 제안합니다.', [MEMO]),
      claudeReply('제안했습니다.'),
    ]);
    await openChat(page);
    await page.getByTestId('chat-settings-save').click();
    await expect(page.getByTestId('chat-error-key')).toBeVisible();
    await page.getByTestId('chat-field-key').fill('sk-ant-test');
    await page.getByTestId('chat-settings-save').click();

    const before = await opfsTexts(page, EXAMPLE);
    const mark = await logMark(page);
    await say(page, '메모 테이블을 만들어 줘');
    await expect(page.getByTestId('chat-assistant')).toHaveCount(2);
    await expect(page.getByTestId('chat-tool')).toHaveText(
      '엔터티 만들기: 메모',
    );
    await expect(page.getByTestId('chat-change-added')).toContainText('memo');
    await expect(page.getByTestId('chat-change-modified')).toContainText(
      'sales',
    );
    expect(await opfsTexts(page, EXAMPLE)).toEqual(before);
    expect(await logSince(page, mark)).toEqual([]);
    expect(requests).toHaveLength(2);
    expect(requests[0]!.headers()['authorization']).toBe('Bearer sk-ant-test');

    await page.getByTestId('chat-apply').click();
    await expect(page.getByTestId('chat-proposal')).toHaveCount(0);
    await expect(page.getByTestId('chat-input')).toBeFocused();
    await whenIdle(page);
    const after = await opfsTexts(page, EXAMPLE);
    expect(after['entities/memo.yaml']).toContain('MEMO');
    await expect(page.getByTestId('node-memo')).toBeVisible();

    await page.getByTestId('undo').click();
    await whenIdle(page);
    expect(await opfsTexts(page, EXAMPLE)).toEqual(before);
    expect(await canUndo(page)).toBe(false);
  });

  test('a local server: the settings are remembered over a reload, the key only when asked', async ({
    page,
  }) => {
    const requests = await serve(page, LOCAL, [
      compatibleReply('안녕하세요.'),
      compatibleReply('또 뵙네요.'),
    ]);
    await openChat(page);
    await page.getByTestId('chat-provider-compatible').click();
    await page.getByTestId('chat-field-model').fill('test-model');
    await page.getByTestId('chat-field-key').fill('local-secret');
    await page.getByTestId('chat-settings-save').click();
    await say(page, '안녕');
    await expect(page.getByTestId('chat-assistant')).toContainText(
      '안녕하세요.',
    );
    expect(requests[0]!.headers()['authorization']).toBe('Bearer local-secret');
    expect(JSON.stringify(await idleState(page))).not.toContain('secret');

    await page.reload();
    await expect.poll(async () => (await idleState(page)).status).toBe('ready');
    await page.getByTestId('panel-tab-chat').click();
    await say(page, '안녕');
    await expect(page.getByTestId('chat-assistant')).toContainText(
      '또 뵙네요.',
    );
    expect(requests[1]!.headers()).not.toHaveProperty('authorization');
  });

  test('no server: the note says what to check, and the turn can be tried again', async ({
    page,
  }) => {
    await page.route(LOCAL, (route) => route.abort());
    await openChat(page);
    await useLocal(page);
    await say(page, '안녕');
    await expect(page.getByTestId('chat-note')).toContainText('OLLAMA_ORIGINS');
    await page.unroute(LOCAL);
    await serve(page, LOCAL, [compatibleReply('안녕하세요.')]);
    await page.getByTestId('chat-retry').click();
    await expect(page.getByTestId('chat-assistant')).toBeVisible();
  });

  test('a long chat scrolls inside; the input stays in sight at 320px; the parts keep the Design System’s sizes', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1024, height: 700 });
    await serve(page, LOCAL, [
      compatibleReply(`${'긴 답입니다.\n'.repeat(80)}끝`, [MEMO]),
      compatibleReply('제안했습니다.'),
    ]);
    await openChat(page);
    await useLocal(page);
    await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('.right-panel')!;
      panel.style.width = '320px';
    });
    await say(page, '길게');
    await expect(page.getByTestId('chat-proposal')).toBeVisible();
    await expect(page.getByTestId('chat-assistant').last()).toBeInViewport();
    for (const id of ['chat-input', 'chat-send', 'chat-apply', 'chat-new']) {
      await expect(page.getByTestId(id), id).toBeInViewport({ ratio: 1 });
    }
    const content = page.locator('.panel-content');
    expect(
      await content.evaluate((e) => [
        e.scrollHeight - e.clientHeight,
        e.scrollWidth - e.clientWidth,
      ]),
    ).toEqual([0, 0]);
    const height = async (id: string) =>
      (await page.getByTestId(id).boundingBox())!.height;
    expect(await height('chat-send')).toBe(40);
    expect(await height('chat-apply')).toBe(32);
    expect(await height('panel-tab-chat')).toBeGreaterThanOrEqual(44);
    if (process.env.CHAT_SHOTS) {
      await page.screenshot({ path: `${process.env.CHAT_SHOTS}/chat-320.png` });
    }
  });
});
