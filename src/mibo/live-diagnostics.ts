// Do not log raw provider/native errors: they may include a URL, an API key or a request echo.
export type LiveStage='view'|'seed'|'register'|'dial'|'negotiate'|'hostMode'|'microphone'|'live';
const labels:Record<LiveStage,string>={view:'读取主机会话',seed:'读取语音上下文',register:'登记通话',dial:'连接语音服务',negotiate:'建立模型会话',hostMode:'主机确认通话',microphone:'启动麦克风',live:'通话中'};
export function liveFailure(provider:'openai'|'qwen',stage:LiveStage,raw?:unknown,fallback='未能完成'){
 const text=typeof raw==='string'?raw:raw instanceof Error?raw.message:'';
 const http=/\bExpected HTTP 101 response but was\s+['"]?([1-5]\d\d)\b/i.exec(text)?.[1]
   ??/\b(?:HTTP(?:\/\d+(?:\.\d+)?)?(?:\s+status)?|status(?:\s+code)?)[\s:=]+['"]?([2-5]\d\d)\b/i.exec(text)?.[1];
 const matches:readonly [RegExp,string,string][]=[
   [/invalid_api_key|invalidapikey|authenticationerror|invalid.?authentication|invalid_access_token/i,'AUTH','密钥未通过验证'],
   [/insufficient_quota|quota_exceeded|arrearage|insufficient balance/i,'QUOTA','额度不足'],
   [/model_not_found|modelnotfound|invalidmodel|modelunsupported/i,'MODEL','模型不可用或无模型权限'],
   [/accessdenied|access_denied|forbidden|permission_denied|unauthorized/i,'ACCESS','服务未授权'],
   [/invalid_parameter|invalidparameter|invalid_request_error/i,'PARAM','请求参数未被接受'],
   [/ratelimit|rate_limit|throttling/i,'RATE','请求被限流'],
   [/UnknownHostException|unable to resolve host|name resolution|no address associated/i,'DNS','域名解析失败'],
   [/SSLHandshake|CertPathValidator|certificate|trust anchor|SSLPeerUnverified|hostname .*not verified/i,'TLS','安全连接或证书校验失败'],
   [/timeout|timed out/i,'TIMEOUT','连接超时'],
   [/connection refused|ECONNREFUSED|unreachable|no route to host|failed to connect/i,'CONNECT','设备无法连接目标服务'],
 ];
 const match=matches.find(([re])=>re.test(text));
 const code=http?'HTTP_'+http:match?.[1]??'UNSPECIFIED';
 const detail=http?('HTTP '+http+({'401':'，请检查所选账户的密钥','403':'，请检查模型和地域的授权','404':'，请核对模型和工作空间','429':'，请求被限流或额度不足'}[http]??'')):match?.[2]??fallback;
 const name=provider==='qwen'?'千问':'OpenAI';
 return {code:provider+'/'+stage+'/'+code,text:name+' · '+labels[stage]+'：'+detail};
}
