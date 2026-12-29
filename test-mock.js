const assert=require('node:assert/strict');
const handler=require('./api/qbo');
Object.assign(process.env,{QBO_CLIENT_ID:'fake-client',QBO_CLIENT_SECRET:'fake-secret',QBO_REDIRECT_URI:'http://localhost:3000/api/qbo',QBO_SESSION_SECRET:'a'.repeat(64),QBO_ENVIRONMENT:'sandbox'});
let cookieJar={};let tokenCalls=0;let refreshCalls=0;let revokeCalls=0;
global.fetch=async(url,opts)=>{
 if(url.includes('/tokens/bearer')){tokenCalls++;if(opts.body.get('grant_type')==='refresh_token')refreshCalls++;return {ok:true,json:async()=>({access_token:'fake-access-secret',refresh_token:'fake-refresh-secret',expires_in:30,x_refresh_token_expires_in:8640000})}}
 if(url.includes('companyinfo')){assert.equal(opts.headers.Authorization,'Bearer fake-access-secret');return {ok:true,json:async()=>({CompanyInfo:{CompanyName:'Mock QBO Company'}})}}
 if(url.includes('/tokens/revoke')){revokeCalls++;assert.equal(JSON.parse(opts.body).token,'fake-refresh-secret');return {ok:true}}
 throw Error('Unexpected URL');
};
async function request(url,method='GET',origin='http://localhost:3000'){
 const headers={};const result={};
 await handler({url,method,headers:{cookie:Object.entries(cookieJar).map(([k,v])=>k+'='+v).join('; '),origin}},{setHeader:(k,v)=>headers[k]=v,getHeader:k=>headers[k],set statusCode(v){result.status=v},end:v=>result.body=v});
 for(const c of headers['Set-Cookie']||[]){const [name,value]=c.split(';')[0].split('=');if(value)cookieJar[name]=value;else delete cookieJar[name]}
 return {...result,headers};
}
(async()=>{
 let r=await request('/api/qbo?action=status');assert.equal(JSON.parse(r.body).connected,false);
 r=await request('/api/qbo?action=connect');assert.equal(r.status,303);let u=new URL(r.headers.Location);assert.equal(u.hostname,'appcenter.intuit.com');assert(!u.searchParams.has('client_secret'));assert.equal(u.searchParams.get('scope'),'com.intuit.quickbooks.accounting');let state=u.searchParams.get('state');
 r=await request('/api/qbo?state=wrong&code=bad&realmId=123');assert.equal(r.headers.Location,'/#qbo-error');assert.equal(tokenCalls,0);
 r=await request('/api/qbo?action=connect');state=new URL(r.headers.Location).searchParams.get('state');
 r=await request('/api/qbo?state='+state+'&code=mock-code&realmId=123');assert.equal(r.headers.Location,'/#qbo');assert.equal(tokenCalls,1);assert(!JSON.stringify(cookieJar).includes('fake-access-secret'));assert(r.headers['Set-Cookie'].join().includes('HttpOnly'));
 r=await request('/api/qbo?action=status');assert.equal(JSON.parse(r.body).verified,true);assert.equal(JSON.parse(r.body).companyName,'Mock QBO Company');assert.equal(refreshCalls,1);
 r=await request('/api/qbo?action=disconnect','POST','https://wrong.example');assert.equal(r.status,403);assert.equal(revokeCalls,0);
 r=await request('/api/qbo?action=disconnect','POST');assert.equal(r.status,200);assert.equal(revokeCalls,1);assert.equal(JSON.parse(r.body).connected,false);
 r=await request('/api/qbo?action=status');assert.equal(JSON.parse(r.body).connected,false);
 console.log('PASS: OAuth URL, state rejection, token exchange, refresh, company verification, CSRF rejection, token revocation, session cleanup');
})().catch(e=>{console.error(e);process.exitCode=1});
