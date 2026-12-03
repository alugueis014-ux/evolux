$ErrorActionPreference = 'Stop'
$p = 'src/app/dashboard/DashboardClient.tsx'
$s = [IO.File]::ReadAllText((Resolve-Path $p))
$a = $s.IndexOf('function PushDispositivo()')
$b = $s.IndexOf('function CentralAutorizacoes', $a)
if ($a -lt 0 -or $b -le $a) { throw 'Componente nao encontrado' }
$novo = @'
function PushDispositivo(){
 const [msg,setMsg]=useState('Ative neste dispositivo para receber avisos com o aplicativo fechado.');
 const [busy,setBusy]=useState(false);
 async function testar(){setBusy(true);try{const token=(await supabase?.auth.getSession())?.data.session?.access_token;if(!token)throw Error('Sessão expirada');const r=await fetchGuia('/api/push',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify({acao:'teste'})});const data=await r.json();if(!r.ok)throw Error(data.error);setMsg('Teste enviado ao serviço Push. Confira o alerta do aparelho.');}catch(e){setMsg(e instanceof Error?e.message:'Falha no teste');}finally{setBusy(false);}}
 async function alterar(ativar:boolean){setBusy(true);try{
  const token=(await supabase?.auth.getSession())?.data.session?.access_token;if(!token)throw Error('Sessão expirada');
  async function api(body:object){const r=await fetchGuia('/api/push',{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();if(!r.ok)throw Error(d.error);return d;}
  if(!('serviceWorker' in navigator)||!('PushManager' in window)||!('Notification' in window))throw Error('Instale o aplicativo em um navegador compatível.');
  if(ativar&&await Notification.requestPermission()!=='granted')throw Error('Permissão não concedida');
  const reg=await navigator.serviceWorker.register('/sw.js');await navigator.serviceWorker.ready;
  let sub=await reg.pushManager.getSubscription();
  if(ativar){const {chave}=await api({acao:'chave'});if(!chave)throw Error('Web Push ainda não configurado no servidor');const bytes=Uint8Array.from(atob(chave.replace(/-/g,'+').replace(/_/g,'/').padEnd(Math.ceil(chave.length/4)*4,'=')),c=>c.charCodeAt(0));sub??=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:bytes});await api({acao:'ativar',inscricao:sub.toJSON()});setMsg('Notificações ativadas neste dispositivo.');}
  else{await api({acao:'desativar'});await sub?.unsubscribe();setMsg('Notificações desativadas.');}
 }catch(e){setMsg(e instanceof Error?e.message:'Falha ao configurar notificações');}finally{setBusy(false);}}
 return <div style={{padding:12,borderBottom:'1px solid #e2e8f0'}}><strong>Notificações no celular</strong><p style={{fontSize:13}}>{msg}</p><div style={{display:'flex',gap:8}}>{[true,false].map(v=><button key={String(v)} disabled={busy} onClick={()=>void alterar(v)} style={{background:v?'#0866D9':'#10264C',color:'white',border:0,borderRadius:8,padding:'10px 16px',cursor:busy?'not-allowed':'pointer'}}>{v?'Ativar':'Desativar'}</button>)}<button disabled={busy} onClick={()=>void testar()} style={{background:'#10264C',color:'white',border:0,borderRadius:8,padding:'10px 16px',cursor:busy?'not-allowed':'pointer'}}>Enviar teste</button></div></div>;
}
'@
[IO.File]::WriteAllText((Resolve-Path $p), $s.Substring(0,$a)+$novo+"`n"+$s.Substring($b), [Text.UTF8Encoding]::new($false))
Write-Host 'Central de notificacoes atualizada.'
