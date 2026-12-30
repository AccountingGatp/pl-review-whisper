const assert=require('node:assert/strict');
const handler=require('./api/qbo');
Object.assign(process.env,{QBO_CLIENT_ID:'fake-client',QBO_CLIENT_SECRET:'fake-secret',QBO_REDIRECT_URI:'http://localhost:3000/api/qbo',QBO_SESSION_SECRET:'a'.repeat(64),QBO_ENVIRONMENT:'sandbox'});
let cookieJar={};let tokenCalls=0;let refreshCalls=0;let revokeCalls=0;
let expectedClasses;
global.fetch=async(url,opts)=>{
 if(url.includes('/tokens/bearer')){tokenCalls++;if(opts.body.get('grant_type')==='refresh_token')refreshCalls++;return {ok:true,json:async()=>({access_token:'fake-access-secret',refresh_token:'fake-refresh-secret',expires_in:30,x_refresh_token_expires_in:8640000})}}
 if(url.includes('/query?')){
   const target=new URL(url);
   assert.equal(target.pathname,'/v3/company/123/query');
   assert.match(target.searchParams.get('query'),/FROM Class WHERE Active = true/);
   return {ok:true,json:async()=>({QueryResponse:{Class:[{Id:'7',FullyQualifiedName:'North:Sales'}]}})};
 }
 if(url.includes('/reports/ProfitAndLoss')){
   const target=new URL(url);
   assert.equal(target.origin,'https://sandbox-quickbooks.api.intuit.com');
   assert.equal(target.pathname,'/v3/company/123/reports/ProfitAndLoss');
   assert.equal(opts.headers.Authorization,'Bearer fake-access-secret');
   assert.equal(target.searchParams.get('class'),expectedClasses||null);
   target.searchParams.delete('class');
   assert.deepEqual(Object.fromEntries(target.searchParams),{start_date:'2025-01-01',end_date:'2025-12-31',accounting_method:'Accrual',summarize_column_by:'Month'});
   return {ok:true,json:async()=>({Columns:{Column:[{}, {ColTitle:'Total'}]},Rows:{Row:[{ColData:[{value:'Sales'},{value:'120.01'}]}]}})};
 }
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
 const report='/api/qbo?action=profit-loss&start_date=2025-01-01&end_date=2025-12-31&accounting_method=Accrual&summarize_column_by=Month';
 assert.equal((await request(report.replace('01-01','02-30'))).status,400);
 assert.equal((await request(report.replace('Month','Invalid'))).status,400);
 r=await request(report+'&realmId=456');
 assert.equal(r.status,200);
 assert.equal(JSON.parse(r.body).report.Rows.Row[0].ColData[1].value,'120.01');
 assert.equal(JSON.parse(r.body).company,'Mock QBO Company');
 assert.deepEqual(JSON.parse((await request('/api/qbo?action=classes')).body),{companyId:'123',classes:[{id:'7',name:'North:Sales'}]});
 assert.equal((await request(report+'&companyId=456&class=7')).status,409);
 assert.equal((await request(report+'&companyId=123&class=bad')).status,400);
 for(expectedClasses of ['7','7,9']){
   assert.equal((await request(report+'&companyId=123&class='+expectedClasses)).status,200);
 }
 r=await request('/api/qbo?action=disconnect','POST','https://wrong.example');assert.equal(r.status,403);assert.equal(revokeCalls,0);
 r=await request('/api/qbo?action=disconnect','POST');assert.equal(r.status,200);assert.equal(revokeCalls,1);assert.equal(JSON.parse(r.body).connected,false);
 r=await request('/api/qbo?action=status');assert.equal(JSON.parse(r.body).connected,false);
 assert.equal((await request(report)).status,401);
 console.log('PASS: Class list and selections, P&L access, filters and company scope, OAuth URL, state rejection, token exchange, refresh, company verification, CSRF rejection, token revocation, session cleanup');
})().catch(e=>{console.error(e);process.exitCode=1});
