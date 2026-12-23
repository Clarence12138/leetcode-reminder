/** 把桥接程序和端口的错误码换成用户能照着做的说明。 */
const HINTS: Readonly<Record<string, string>> = {
  PERMISSION: '还没有授予本机通信权限，请到小刷记设置的「AI 答疑」里重新开启。',
  PERMISSION_PENDING: '权限刚授予，浏览器后台还没有生效。请到扩展管理页重新加载小刷记，再刷新本页。',
  HOST_MISSING: '没有找到桥接程序，请按小刷记设置里「AI 答疑」的说明安装。',
  HOST_FORBIDDEN: '桥接程序没有放行这个扩展，请用设置里显示的命令重新安装。',
  HOST_EXITED: '桥接程序意外退出，请重新安装后再试。',
  CLI_MISSING: '本机没有找到这个 agent 的命令；如果刚装好，请重新安装一次桥接程序。',
  CLI_FAILED: 'agent 没能完成回答。',
  TIMEOUT: '等了太久没有回答，已停止。',
  DISCONNECTED: '和扩展后台的连接断开了，请刷新页面再试。',
  BAD_REQUEST: '桥接程序不接受这次请求，可能是版本不一致，请重新安装。',
};

const MAX_DETAIL = 400;

export function describeTutorError(code: string, message: string): string {
  const hint = HINTS[code] ?? '答疑失败。';
  const detail = message.trim().slice(0, MAX_DETAIL);
  return detail ? `${hint}\n${detail}` : hint;
}
