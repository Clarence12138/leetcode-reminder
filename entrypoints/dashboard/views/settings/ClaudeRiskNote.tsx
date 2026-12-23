import { Icon } from '../../../../src/ui/Icon';

const TERMS_URL = 'https://code.claude.com/docs/en/legal-and-compliance#authentication-and-credential-use';

/** 选用 Claude Code 时的风险提示，默认收起。 */
export function ClaudeRiskNote(): React.ReactElement {
  return (
    <details className="risk-note">
      <summary>
        <Icon name="alert" size={14} />使用 Claude Code 的风险提示<Icon className="risk-caret" name="chevron" size={14} />
      </summary>
      <div>
        <p><b>原理</b>：提问时，扩展通过桥接程序启动你本机安装的官方 Claude Code，由它用你自己登录的账号和额度回答。扩展不读取、也不保存你的登录凭证。</p>
        <p><b>风险</b>：Anthropic 不允许第三方产品替用户通过 Claude 订阅（Free、Pro、Max、Ultra）发送请求，并要求这类产品使用 API key。在本机启动官方程序算不算这种情况，条款没有明说，小刷记也没有获得官方许可。Anthropic 可能不经通知就限制这种用法，也不排除影响你的账号。</p>
        <p>介意的话，请在上面换成其他 agent；它们同样受各自的服务条款约束。<a href={TERMS_URL} rel="noreferrer" target="_blank">查看 Anthropic 官方条款</a></p>
      </div>
    </details>
  );
}
