'use strict';
const crypto = require('node:crypto');
const AUTH = 'https://appcenter.intuit.com/connect/oauth2';
const TOKEN = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';
const REVOKE = 'https://developer.api.intuit.com/v2/oauth2/tokens/revoke';
const STATE = 'gatp_qbo_state', SESSION = 'gatp_qbo_session';
function config() {
  const id = process.env.QBO_CLIENT_ID, secret = process.env.QBO_CLIENT_SECRET;
  const redirectRaw = process.env.QBO_REDIRECT_URI, session = process.env.QBO_SESSION_SECRET;
  // Vercel environment values can accidentally contain pasted leading/trailing whitespace.
  // Trim only the outside; reject embedded whitespace so the URI sent to Intuit is exact.
  const redirect = typeof redirectRaw === 'string' ? redirectRaw.trim() : '';
  const environment = (process.env.QBO_ENVIRONMENT || 'sandbox').trim().toLowerCase();
  if (!id || !secret || !redirect || /\\s/.test(redirect) || !session || session.length < 32 || !['sandbox','production'].includes(environment)) throw Error('Configuration incomplete or invalid');
  const url = new URL(redirect);
  if (url.pathname !== '/api/qbo' || url.search || url.hash || url.username || url.password || (url.protocol !== 'https:' && !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) throw Error('Invalid redirect URI');
  return { id, secret, redirect, environment, origin:url.origin, secure:url.protocol==='https:', key:crypto.createHash('sha256').update(session).digest() };
}
function seal(value, name, c) {
  const iv = crypto.randomBytes(12), cipher = crypto.createCipheriv('aes-256-gcm', c.key, iv);
  cipher.setAAD(Buffer.from(name));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
  return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64url');
}
function read(req,name,c) {
  try {
    const cookie=(req.headers.cookie||'').split(';').map(s=>s.trim()).find(s=>s.startsWith(name+'='));
    if (!cookie) return null;
    const b=Buffer.from(cookie.slice(name.length+1),'base64url');
    const dec=crypto.createDecipheriv('aes-256-gcm',c.key,b.subarray(0,12));
    dec.setAAD(Buffer.from(name));dec.setAuthTag(b.subarray(12,28));
    return JSON.parse(Buffer.concat([dec.update(b.subarray(28)),dec.final()]).toString());
  } catch {return null}
}
function cookie(res,name,value,age,c) {
  const line=name+'='+value+'; Path=/api/qbo; HttpOnly; SameSite=Lax; Max-Age='+age+(c.secure?'; Secure':'');
  if(line.length>4090)throw Error('Session cookie too large');
  let prior=res.getHeader('Set-Cookie')||[];
  if(!Array.isArray(prior))prior=[prior];
  res.setHeader('Set-Cookie',[...prior,line]);
}
function remove(res,name,c){cookie(res,name,'',0,c)}
function json(res,status,data){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.end(JSON.stringify(data))}
function jump(res,url){res.statusCode=303;res.setHeader('Location',url);res.end()}
function eq(x,y){if(typeof x!=='string'||typeof y!=='string')return false;let a=Buffer.from(x),b=Buffer.from(y);return a.length===b.length&&crypto.timingSafeEqual(a,b)}
function basic(c){return 'Basic '+Buffer.from(c.id+':'+c.secret).toString('base64')}
async function token(c, params) {
  const r=await fetch(TOKEN,{method:'POST',headers:{Authorization:basic(c),Accept:'application/json','Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(params),signal:AbortSignal.timeout(15000)});
  let t={};try{t=await r.json()}catch{}
  if(!r.ok||!t.access_token||!t.refresh_token){const e=Error('Intuit token exchange failed');e.invalid=t.error==='invalid_grant';throw e}
  const now=Date.now();return {a:t.access_token,r:t.refresh_token,expires:now+Number(t.expires_in||3600)*1000,refreshExpires:now+Number(t.x_refresh_token_expires_in||8640000)*1000};
}
function save(res,c,session) {
  const age=Math.max(1,Math.min(60*60*24*90,Math.floor((session.refreshExpires-Date.now())/1000)));
  cookie(res,SESSION,seal(session,SESSION,c),age,c);
}
async function refresh(res,c,s){const newer=await token(c,{grant_type:'refresh_token',refresh_token:s.r});const updated={...s,...newer};save(res,c,updated);return updated}
async function getCompanyData(c,s,path){
  const root=c.environment==='sandbox'?'https://sandbox-quickbooks.api.intuit.com':'https://quickbooks.api.intuit.com';
  const realm=encodeURIComponent(s.realmId);const r=await fetch(root+'/v3/company/'+realm+'/'+path,{headers:{Authorization:'Bearer '+s.a,Accept:'application/json'},signal:AbortSignal.timeout(15000)});
  if(!r.ok){const e=Error('Company verification failed');e.status=r.status;throw e}
  return r.json();
}
async function verify(c,s){
  const data=await getCompanyData(c,s,'companyinfo/'+encodeURIComponent(s.realmId));
  return data.CompanyInfo?.CompanyName||data.CompanyInfo?.LegalName||'QuickBooks company';
}
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','no-store, max-age=0');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('X-Content-Type-Options','nosniff');
  const q=new URL(req.url,'http://localhost').searchParams,action=q.get('action')||'';
  let c;try{c=config()}catch{
    if(q.has('code')||q.has('state')||q.has('error'))return jump(res,'/#qbo-error');
    return json(res,action==='status'?200:503,{configured:false,connected:false,message:'Configure QBO_CLIENT_ID, QBO_CLIENT_SECRET, QBO_REDIRECT_URI, QBO_SESSION_SECRET and QBO_ENVIRONMENT on the server.'})
  }
  const base={configured:true,environment:c.environment};
  let s=read(req,SESSION,c);
  if(s&&(s.environment!==c.environment||s.refreshExpires<=Date.now())){remove(res,SESSION,c);s=null}
  if(action==='connect'&&req.method==='GET'){
    if(s)return jump(res,'/#qbo');
    const state=crypto.randomBytes(32).toString('base64url');cookie(res,STATE,seal({state,expires:Date.now()+10*60*1000},STATE,c),600,c);
    const u=new URL(AUTH);u.search=new URLSearchParams({client_id:c.id,response_type:'code',scope:'com.intuit.quickbooks.accounting',redirect_uri:c.redirect,state}).toString();
    return jump(res,u.toString());
  }
  if(req.method==='GET'&&(q.has('code')||q.has('error')||q.has('state'))){
    const pending=read(req,STATE,c);remove(res,STATE,c);
    if(!pending||pending.expires<Date.now()||!eq(pending.state,q.get('state')))return jump(res,'/#qbo-error');
    if(q.has('error'))return jump(res,'/#qbo-denied');
    const realmId=q.get('realmId'),code=q.get('code');
    if(!realmId||!/^\d+$/.test(realmId)||!code||code.length>2048)return jump(res,'/#qbo-error');
    try{const t=await token(c,{grant_type:'authorization_code',code,redirect_uri:c.redirect});save(res,c,{...t,realmId,environment:c.environment});return jump(res,'/#qbo')}
    catch{return jump(res,'/#qbo-error')}
  }
  if((action==='profit-loss'||action==='classes') && req.method==='GET'){
    if(!s)return json(res,401,{message:'Connect a company in QBO Connection first.'});
    const start=q.get('start_date'), end=q.get('end_date');
    const basis=q.get('accounting_method'), group=q.get('summarize_column_by');
    const validDate=d=>/^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(Date.parse(d)) && new Date(d).toISOString().startsWith(d);
    if(action==='profit-loss' && (!validDate(start)||!validDate(end)||start>end||!['Cash','Accrual'].includes(basis)||!['Total','Month','Quarter','Year'].includes(group)))
      return json(res,400,{message:'Check the report dates, accounting method and columns.'});
    const params=new URLSearchParams({start_date:start,end_date:end,accounting_method:basis,summarize_column_by:group});
    if(q.has('class')){
      const ids=q.get('class');
      if(q.get('companyId')!==s.realmId)return json(res,409,{message:'Company changed. Reopen P&L Report to refresh classes.'});
      if(!/^[1-9]\d*(,[1-9]\d*)*$/.test(ids)||ids.length>4000)
        return json(res,400,{message:'Choose a valid class selection or fewer classes.'});
      params.set('class',ids);
    }
    async function load(){
      if(action==='classes'){
        const classes=[];
        for(let start=1;;start+=1000){
          const query='SELECT * FROM Class WHERE Active = true STARTPOSITION '+start+' MAXRESULTS 1000';
          const data=await getCompanyData(c,s,'query?'+new URLSearchParams({query}));
          if(!data.QueryResponse)throw Error('Invalid class response');
          const page=data.QueryResponse.Class||[];
          for(const item of page)classes.push({id:item.Id,name:item.FullyQualifiedName||item.Name});
          if(page.length<1000)break;
        }
        return {companyId:s.realmId,classes};
      }
      const company=await verify(c,s);
      const report=await getCompanyData(c,s,'reports/ProfitAndLoss?'+params);
      if(!report.Columns?.Column?.length || report.Fault)throw Error('Invalid report');
      return {company,report};
    }
    try{
      if(s.expires<Date.now()+60000)s=await refresh(res,c,s);
      let result;
      try{result=await load()}
      catch(e){
        if(e.status!==401)throw e;
        s=await refresh(res,c,s);
        result=await load();
      }
      return json(res,200,result);
    }catch(e){
      if(e.invalid)remove(res,SESSION,c);
      if(e.invalid||e.status===401)return json(res,401,{message:'Reconnect your company in QBO Connection.'});
      if(action==='classes')return json(res,502,{message:'Unable to load QuickBooks classes.'});
      return json(res,502,{message:'QuickBooks could not return this report. Check company access and date range, then retry.'});
    }
  }
  if(action==='status'&&req.method==='GET'){
    if(!s)return json(res,200,{...base,connected:false});
    try{
      if(s.expires<Date.now()+60000)s=await refresh(res,c,s);
      let companyName;try{companyName=await verify(c,s)}catch(e){if(e.status!==401)throw e;s=await refresh(res,c,s);companyName=await verify(c,s)}
      return json(res,200,{...base,connected:true,verified:true,realmId:s.realmId,companyName});
    }catch(e){if(e.invalid){remove(res,SESSION,c);return json(res,200,{...base,connected:false,message:'Authorization has expired. Reconnect to QuickBooks.'})}
      return json(res,200,{...base,connected:true,verified:false,realmId:s.realmId,message:'Authorization exists, but QuickBooks company verification failed. Try again or disconnect and reconnect.'})
    }
  }
  if(action==='disconnect'&&req.method==='POST'){
    if(req.headers.origin!==c.origin)return json(res,403,{...base,message:'Request origin not allowed.'});
    if(!s)return json(res,200,{...base,connected:false});
    try{
      const r=await fetch(REVOKE,{method:'POST',headers:{Authorization:basic(c),Accept:'application/json','Content-Type':'application/json'},body:JSON.stringify({token:s.r}),signal:AbortSignal.timeout(15000)});
      if(!r.ok)return json(res,502,{...base,connected:true,message:'Intuit could not revoke the token. Try again or disconnect inside QuickBooks.'});
      remove(res,SESSION,c);return json(res,200,{...base,connected:false,message:'QuickBooks disconnected.'});
    }catch{return json(res,502,{...base,connected:true,message:'Unable to reach Intuit. Try again.'})}
  }
  return json(res,405,{...base,message:'Unsupported request'});
};
