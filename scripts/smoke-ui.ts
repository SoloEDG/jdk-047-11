/* 浏览器外的 UI 冒烟测试：jsdom + Vite SSR 加载真实 App，
   完整走一遍 选剧本→锁定→看三态树→试听分支→落子→合作应手→结算→存档重开→切回自由演奏。
   一次性准备：npm i -D jsdom
   运行：npx tsx scripts/smoke-ui.ts */
import { JSDOM } from 'jsdom';

const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', {
  url: 'http://127.0.0.1/',
  pretendToBeVisual: true,
});
const { window } = dom;
const defineGlobal = (name: string, value: unknown) => {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
};
defineGlobal('window', window);
defineGlobal('document', window.document);
defineGlobal('navigator', window.navigator);
defineGlobal('localStorage', window.localStorage);
defineGlobal('HTMLElement', window.HTMLElement);
defineGlobal('Element', window.Element);
defineGlobal('Node', window.Node);
if (window.requestAnimationFrame) defineGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => window.requestAnimationFrame(cb));
// jsdom 不实现画布与滚动；组件本身对 null context 有守卫，这里静默平台缺口。
window.scrollTo = () => {};
window.HTMLCanvasElement.prototype.getContext = () => null as unknown as CanvasRenderingContext2D;

const errors: string[] = [];
window.addEventListener('error', event => errors.push(`window.error: ${event.message}`));
const originalConsoleError = console.error;
console.error = (...args: unknown[]) => {
  const text = args.map(a => (a instanceof Error ? a.stack ?? a.message : String(a))).join(' ');
  const benign = text.includes('Download the React DevTools')
    || text.includes('React will try to recreate')
    || text.includes('Not implemented: HTMLCanvasElement')
    || text.includes('Not implemented: window.scrollTo');
  if (!benign) errors.push(`console.error: ${text.slice(0, 500)}`);
  originalConsoleError(...args);
};

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
const $ = <T extends Element = HTMLElement>(selector: string): T => {
  const element = window.document.querySelector<T>(selector);
  if (!element) throw new Error(`缺少元素：${selector}`);
  return element;
};
function buttonsByText(text: string): HTMLButtonElement[] {
  return [...window.document.querySelectorAll('button')].filter(button => button.textContent?.includes(text));
}
function clickButton(text: string, index = 0): HTMLButtonElement {
  const buttons = buttonsByText(text);
  if (buttons.length === 0) throw new Error(`找不到按钮：${text}`);
  const button = buttons[index];
  button.click();
  return button;
}
function candidateCard(coord: string): HTMLElement {
  const cards = [...window.document.querySelectorAll('.candidate-card')] as HTMLElement[];
  const card = cards.find(element => element.querySelector('.candidate-move b')?.textContent?.trim() === coord);
  if (!card) throw new Error(`找不到候选卡 ${coord}；现有：${cards.map(c => c.querySelector('.candidate-move b')?.textContent).join(', ')}`);
  return card;
}

async function main() {
  const React = await import('react');
  const { createRoot } = await import('react-dom/client');
  const vite = await import('vite');
  const server = await vite.createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error' });
  try {
    const appModule = await server.ssrLoadModule('/src/app/App.tsx');
    const container = $('#root') as HTMLDivElement;
    const root = createRoot(container);
    root.render(React.createElement(appModule.App));
    await sleep(150);

    const bodyText = () => window.document.body.textContent ?? '';
    if (!bodyText().includes('对抗式细胞二重奏')) throw new Error('未渲染对决模式标题');
    if (!bodyText().includes('远近交错')) throw new Error('未渲染场景预设');
    console.log('✓ App 挂载，设置页与场景预设渲染');

    // 选择微局剧本并锁定开局
    clickButton('单线合作微局');
    await sleep(30);
    clickButton('锁定配置 · 开局对局');
    await sleep(160);
    if (!bodyText().includes('搜索完整')) throw new Error('应对树未报告完整搜索');
    if (!bodyText().includes('仅一条合作路线')) throw new Error('未出现“仅一条合作路线”判定');
    if (!bodyText().includes('保证达成')) throw new Error('图例缺少保证达成说明');
    const badges = [...window.document.querySelectorAll('.class-badge')].map(el => el.textContent?.trim());
    console.log('✓ 开局后应对树判定徽章：', badges.filter((_, i) => i < 6).join(' | '));

    // 点击 (3,3) 候选 → 进入试听后继
    candidateCard('(3,3)').querySelector<HTMLButtonElement>('.candidate-main')!.click();
    await sleep(80);
    if (!bodyText().includes('树路线试听')) throw new Error('点击分支后未进入试听横幅');
    if (!buttonsByText('采用此应手实战').length) throw new Error('试听深度 1 时缺少采用按钮');
    console.log('✓ 点击候选应手后自动进入对应后继（试听横幅出现）');

    // 采用该应手作为实战第一手
    clickButton('采用此应手实战');
    await sleep(180);
    if (bodyText().includes('树路线试听')) throw new Error('采用后试听横幅未关闭');
    const storedAfterFirst = JSON.parse(window.localStorage.getItem('cellular-duels-v1') ?? '[]');
    if (!storedAfterFirst.length || storedAfterFirst[0].moves.length !== 1) throw new Error('第一手未保存到对局档案');
    if (storedAfterFirst[0].moves[0].budgetAfter.join('/') !== '1/0') throw new Error('预算变化记录错误');
    console.log('✓ 第一手已提交并保存预算变化 1/0，树已重根到玩家二');

    // 在玩家二的候选树中选择合作应手 (4,4) 的“落子实战”
    const p2Card = candidateCard('(4,4)');
    const commit = p2Card.querySelector<HTMLButtonElement>('.commit-button');
    if (!commit) throw new Error('玩家二 (4,4) 候选缺少落子实战按钮');
    commit.click();
    await sleep(220);
    if (!bodyText().includes('对局已结算')) throw new Error('终局未显示结算状态');
    if (!bodyText().includes('玩家一（先手） 获胜')) throw new Error('微局合作线路结算应为玩家一胜');
    const storedFinal = JSON.parse(window.localStorage.getItem('cellular-duels-v1') ?? '[]')[0];
    if (storedFinal.status !== 'finished' || storedFinal.moves.length !== 2) throw new Error('终局记录不完整');
    if (!storedFinal.settlement || storedFinal.settlement.winner !== 0) throw new Error('结算未保存');
    if (!storedFinal.settlement.snapshot.checks.length) throw new Error('结算缺少拍点判分');
    console.log('✓ 第二手（合作应手 4,4）后结算玩家一胜，记录含输入/预算/判分');

    // 重新打开对局 → 重算
    clickButton('打开重算');
    await sleep(180);
    if (!bodyText().includes('每个判断均重新计算')) throw new Error('重开提示缺失');
    if (!bodyText().includes('玩家一（先手） 获胜')) throw new Error('重开后结算未重算恢复');
    console.log('✓ 重新打开对局并重算所有判断');

    // 切回自由演奏，确认旧模式独立可用
    const tabs = window.document.querySelectorAll('button[role="tab"]');
    [...tabs].find(button => button.textContent?.includes('自由演奏'))!.click();
    await sleep(120);
    if (!bodyText().includes('细胞自动机乐队')) throw new Error('自由演奏模式未渲染');
    if (!bodyText().includes('演出录制')) throw new Error('自由演奏录制面板缺失');
    if (!bodyText().includes('节奏编排')) throw new Error('自由演奏节奏面板缺失');
    console.log('✓ 自由演奏模式保持独立可用');

    // 切回对决 tab
    [...tabs].find(button => button.textContent?.includes('对抗式细胞二重奏'))!.click();
    await sleep(80);
    if (!bodyText().includes('对局档案')) throw new Error('切回对决失败');
    console.log('✓ 模式切换双向正常，两个工作台共存');

    await sleep(50);
    if (errors.length) {
      throw new Error('运行期错误：\n' + errors.slice(0, 10).join('\n'));
    }
    root.unmount();
    console.log('\nUI 冒烟测试全部通过。');
  } finally {
    await server.close();
  }
}

main().catch(error => {
  console.error('SMOKE FAILED:', error);
  if (errors.length) console.error('collected errors:\n' + errors.slice(0, 10).join('\n'));
  process.exit(1);
});
