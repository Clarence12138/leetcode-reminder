import { answerEditorRequests, type MonacoLike } from '../src/tutor/editor-channel';

/** 运行在页面环境里，只在用户向 AI 提问时应答一次编辑器内容。 */
export default defineContentScript({
  matches: ['https://leetcode.cn/problems/*'],
  runAt: 'document_start',
  world: 'MAIN',
  main() {
    answerEditorRequests(() => (window as { monaco?: MonacoLike }).monaco);
  },
});
