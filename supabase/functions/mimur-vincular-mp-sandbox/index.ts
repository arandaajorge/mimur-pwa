const project = 'https://hzkaiqurrzqngzanmppg.supabase.co';
const app = 'https://mimur-pruebas-checkout.stonyheather129.chatgpt.site';
const callback = project + '/functions/v1/mimur-vincular-mp-sandbox';
const encode = new TextEncoder();
const base64 = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
const hash = async (s: string) => new Uint8Array(await crypto.subtle.digest('SHA-256', encode.encode(s)));
const hex = (bytes: Uint8Array) => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');

async function seal(key: string, musician: string, token: object) {
  const aes = await crypto.subtle.importKey('raw', Uint8Array.from(key.match(/../g)!, x => parseInt(x, 16)), 'AES-GCM', false, ['encrypt']);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:encode.encode(musician)}, aes, encode.encode(JSON.stringify(token)));
  return 'v1.' + base64(iv) + '.' + base64(new Uint8Array(encrypted));
}

Deno.serve(async request => {
  const origin = request.headers.get('Origin');
  const headers = new Headers({'Cache-Control':'no-store','Referrer-Policy':'no-referrer',Vary:'Origin'});
  if (origin === app) headers.set('Access-Control-Allow-Origin', app);
  const json = (body: object, status: number) => Response.json(body,{status,headers});
  const back = (state: string) => {
    headers.set('Location',app+'/?vinculacion_mp='+state);
    return new Response(null,{status:303,headers});
  };
  if (request.method === 'OPTIONS' && origin === app) {
    headers.set('Access-Control-Allow-Methods','POST, OPTIONS');
    headers.set('Access-Control-Allow-Headers','authorization, apikey, content-type, x-client-info');
    return new Response(null,{status:204,headers});
  }
  if (!['GET','POST'].includes(request.method)) return json({error:'Método no permitido.'},405);
  if (request.method === 'POST' && origin !== app) return json({error:'Origen no autorizado.'},403);

  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const clientId = Deno.env.get('MIMUR_MP_SANDBOX_OAUTH_CLIENT_ID')?.trim();
  const clientSecret = Deno.env.get('MIMUR_MP_SANDBOX_OAUTH_CLIENT_SECRET')?.trim();
  if (Deno.env.get('SUPABASE_URL') !== project || !service || !clientId || !/^\d+$/.test(clientId) ||
      !clientSecret) {
    console.warn('MiMuR Sandbox OAuth config', {
      sandboxProject: Deno.env.get('SUPABASE_URL') === project,
      serviceKeyPresent: Boolean(service),
      clientIdPresent: Boolean(clientId),
      clientIdNumeric: /^\d+$/.test(clientId ?? ''),
      clientSecretPresent: Boolean(clientSecret)
    });
    return request.method === 'GET' ? back('no_disponible') : json({error:'La vinculación de prueba aún no está configurada.'},503);
  }

  const rpc = (name: string, body: object) => fetch(project+'/rest/v1/rpc/'+name,{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{apikey:service,Authorization:'Bearer '+service,'Content-Type':'application/json'},
    body:JSON.stringify(body)
  });

  let callbackStage = 'state';
  const callbackFailure = (
    stage: string,
    details: {
      status?: number;
      requestId?: string;
      providerError?: string;
      providerMessage?: string;
      causes?: Array<{ code?: string; description?: string }>;
    } = {}
  ) => {
    console.warn('MiMuR Sandbox OAuth callback', {
      stage,
      status: details.status,
      providerRequestId: details.requestId,
      providerError: details.providerError,
      providerMessage: details.providerMessage?.slice(0, 240),
      providerCauses: details.causes?.slice(0, 5).map(cause => ({
        code: cause.code?.slice(0, 100),
        description: cause.description?.slice(0, 240)
      }))
    });
    return back('error');
  };

  try {
    if (request.method === 'POST') {
      const authorization = request.headers.get('Authorization');
      if (!authorization?.startsWith('Bearer ')) return json({error:'Inicia sesión.'},401);
      const auth = await fetch(project+'/auth/v1/user',{
        headers:{apikey:service,Authorization:authorization},redirect:'error',signal:AbortSignal.timeout(10000)
      });
      if (!auth.ok) return json({error:'No se pudo verificar la sesión.'},auth.status < 500 ? 401 : 503);
      const {id} = await auth.json();
      const state = base64(crypto.getRandomValues(new Uint8Array(32)));
      const verifier = base64(crypto.getRandomValues(new Uint8Array(32)));
      const start = await rpc('iniciar_oauth_musico_sandbox',{p_owner:id,p_state:hex(await hash(state)),p_verifier:verifier});
      if (!start.ok) return json({error:'No se pudo iniciar la vinculación.'},503);
      if (await start.json() !== true) return json({error:'Necesitas un perfil de músico aprobado.'},403);
      const url = new URL('https://auth.mercadopago.com.mx/authorization');
      url.search = new URLSearchParams({
        client_id:clientId,response_type:'code',platform_id:'mp',redirect_uri:callback,state,
        code_challenge:base64(await hash(verifier)),code_challenge_method:'S256'
      }).toString();
      return json({authorization_url:url.href},200);
    }

    const params = new URL(request.url).searchParams;
    const states = params.getAll('state');
    if (states.length !== 1 || !/^[\w-]{43}$/.test(states[0])) return back('invalida');
    const used = await rpc('consumir_oauth_musico_sandbox',{p_state:hex(await hash(states[0]))});
    if (!used.ok) return callbackFailure(callbackStage, {status:used.status});
    const [attempt] = await used.json();
    if (!attempt) return back('invalida');
    if (params.has('error')) return back('cancelada');
    const codes = params.getAll('code');
    if (codes.length !== 1 || !codes[0] || codes[0].length > 2048) return back('invalida');

    callbackStage = 'vault';
    const keyResult = await rpc('clave_oauth_musico_sandbox', {});
    if (!keyResult.ok) return callbackFailure(callbackStage, {status:keyResult.status});
    const encryptionKey = await keyResult.json();
    if (typeof encryptionKey !== 'string' || !/^[a-f0-9]{64}$/i.test(encryptionKey)) return callbackFailure(callbackStage);

    callbackStage = 'token_exchange';
    const exchange = await fetch('https://api.mercadopago.com/oauth/token',{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
      headers:{'Content-Type':'application/json',Accept:'application/json'},
      body:JSON.stringify({
        client_id:clientId,client_secret:clientSecret,grant_type:'authorization_code',
        code:codes[0],redirect_uri:callback,code_verifier:attempt.verifier,test_token:'true'
      })
    });
    if (!exchange.ok) {
      const result = await exchange.json().catch(() => null);
      const providerError = typeof result?.error === 'string' ? result.error.slice(0, 100) : undefined;
      const providerMessage = typeof result?.message === 'string'
        ? result.message
        : typeof result?.error_description === 'string' ? result.error_description : undefined;
      const causes = Array.isArray(result?.cause)
        ? result.cause.slice(0, 5).map((cause: any) => ({
            code: typeof cause?.code === 'string' ? cause.code : undefined,
            description: typeof cause?.description === 'string' ? cause.description : undefined
          }))
        : undefined;
      return callbackFailure(callbackStage, {
        status: exchange.status,
        requestId: exchange.headers.get('x-request-id') ?? exchange.headers.get('x-correlation-id') ?? undefined,
        providerError,
        providerMessage,
        causes
      });
    }
    callbackStage = 'token_validation';
    const token = await exchange.json();
    const merchant = String(token.user_id ?? '');
    if (token.live_mode !== false) return callbackFailure('token_not_sandbox');
    if (!/^[1-9]\d{0,19}$/.test(merchant) ||
        (typeof token.user_id === 'number' && !Number.isSafeInteger(token.user_id)) ||
        typeof token.access_token !== 'string' || !token.access_token ||
        typeof token.refresh_token !== 'string' || !token.refresh_token ||
        !Number.isSafeInteger(token.expires_in) || token.expires_in <= 0) return callbackFailure(callbackStage);

    callbackStage = 'store';
    const stored = await rpc('guardar_oauth_musico_sandbox',{
      p_musician:attempt.musician_id,p_owner:attempt.owner_id,p_merchant:merchant,
      p_expires:new Date(Date.now()+token.expires_in*1000).toISOString(),
      p_tokens:await seal(encryptionKey,attempt.musician_id,{access_token:token.access_token,refresh_token:token.refresh_token})
    });
    return stored.ok && await stored.json() === true ? back('vinculada') : callbackFailure(callbackStage, {status:stored.status});
  } catch {
    return request.method === 'GET' ? callbackFailure(callbackStage) : json({error:'No se pudo iniciar la vinculación.'},503);
  }
});
