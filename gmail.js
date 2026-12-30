const el = id => document.getElementById(id)
const compose = 'https://www.googleapis.com/auth/gmail.compose'
const dialog = el('draftDialog')
const form = el('draftForm')
let session, expiry, client, loading, busy = false
let status = 'Connect Gmail for this tab. Reloading the page requires reconnecting.'

function update(){
  el('mailStatus').textContent = el('draftAccount').textContent = session ? 'Connected as '+session.email : status
  for(const id of ['mailConnect','draftConnect']){
    el(id).hidden = !!session
    el(id).disabled = busy || !client
  }
  el('mailDisconnect').hidden = !session
  el('mailDisconnect').disabled = busy
  el('draftSave').hidden = !session
  el('draftSave').disabled = busy
  el('draftCancel').disabled = busy
  for(const field of form.querySelectorAll('input,textarea')) field.readOnly = busy
}

function clearSession(reason){
  clearTimeout(expiry)
  session = null
  status = reason
  update()
}

function failed(){
  busy = false
  clearSession('Gmail connection incomplete. Allow pop-ups and grant Gmail access, then retry.')
}

async function authorized(response){
  try {
    if(!response.access_token || !response.scope?.split(' ').includes(compose)) return failed()
    const token = response.access_token
    const profile = await fetch('https://www.googleapis.com/oauth2/v3/userinfo',{
      headers:{Authorization:'Bearer '+token},signal:AbortSignal.timeout(15000)
    })
    const {email,email_verified} = await profile.json()
    if(!profile.ok || !email || !email_verified) return failed()
    session = {email,token}
    expiry = setTimeout(()=>clearSession('Gmail session expired. Reconnect to save a draft.'),Math.max(0,Number(response.expires_in)-30)*1000)
    busy = false
    update()
  } catch { failed() }
}

async function prepare(){
  if(client || loading) return
  loading = true
  status = 'Checking Gmail setup…'
  update()
  try {
    const {clientId} = await (await fetch('/api/gmail')).json()
    if(!clientId){
      status = 'Gmail setup required. Configure GOOGLE_CLIENT_ID on the server and redeploy.'
      return
    }
    if(!window.google?.accounts?.oauth2){
      await new Promise((resolve,reject)=>{
        const script = document.createElement('script')
        script.src = 'https://accounts.google.com/gsi/client'
        script.onload = resolve
        script.onerror = reject
        document.head.append(script)
      })
    }
    client = window.google.accounts.oauth2.initTokenClient({
      client_id:clientId,scope:'email '+compose,include_granted_scopes:false,
      callback:authorized,error_callback:failed
    })
    status = 'Connect Gmail for this tab. Reloading the page requires reconnecting.'
  } catch {
    status = 'Could not load Google sign-in. Check the connection and reopen this page.'
  } finally {
    loading = false
    update()
  }
}

document.querySelector('[data-page="page2"]').addEventListener('click',prepare)
if(!el('page2').classList.contains('hidden')) prepare()
el('mailConnect').onclick = el('draftConnect').onclick = ()=>{
  busy = true
  status = 'Waiting for Google sign-in…'
  update()
  try { client.requestAccessToken({prompt:'select_account'}) } catch { failed() }
}
el('mailDisconnect').onclick = ()=>{
  const token = session.token
  clearSession('Disconnected in this tab.')
  window.google.accounts.oauth2.revoke(token,()=>{})
}

el('openDraft').onclick = ()=>{
  el('draftNotice').textContent = el('draftMessage').textContent = ''
  update()
  dialog.showModal()
  prepare()
}
el('draftCancel').onclick = ()=>dialog.close()
dialog.oncancel = event=>{ if(busy) event.preventDefault() }

// RFC 2047 encoded words keep Unicode subjects intact across folded header lines.
function encode(text){
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for(const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}
export function rawDraft(to,subject,body){
  if(!/^[a-z0-9.!#$%&'*+/=?^_\x60{|}~-]+@[a-z0-9.-]+$/i.test(to) || /[\r\n]/.test(to+subject)) throw Error('Invalid header')
  const words = subject.match(/.{1,10}/gsu).map(part=> '=?UTF-8?B?'+encode(part)+'?=')
  const content = encode(body.replace(/\r\n?|\n/g,'\r\n')).match(/.{1,76}/g)
  const mime = ['To: '+to,'Subject: '+words.join('\r\n '),'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8','Content-Transfer-Encoding: base64','',...content].join('\r\n')
  return encode(mime).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')
}

form.onsubmit = async event=>{
  event.preventDefault()
  if(busy || !session) return
  const {to,subject,body} = Object.fromEntries(new FormData(form))
  const message = el('draftMessage')
  if(!subject.trim() || !body.trim()){
    message.textContent = 'Enter a subject and body.'
    return
  }
  let raw
  try { raw = rawDraft(to,subject,body) }
  catch { message.textContent = 'Enter a single valid recipient and subject.'; return }
  const {email,token} = session
  busy = true
  update()
  message.textContent = 'Saving draft…'
  try {
    const response = await fetch('https://gmail.googleapis.com/gmail/v1/users/me/drafts',{
      method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({message:{raw}}),signal:AbortSignal.timeout(20000)
    })
    if(response.status===401){
      clearSession('Reconnect Gmail to save your draft.')
      message.textContent = ''
      return
    }
    if(response.status===403){
      message.textContent = 'Access denied. Check Gmail API activation and account permissions.'
      return
    }
    if(!response.ok || !(await response.json()).id) throw Error()
    form.reset()
    dialog.close()
    el('draftNotice').textContent = 'Draft saved in '+email+'. No email was sent.'
  } catch {
    message.textContent = 'Could not confirm the save. Check Gmail Drafts before retrying.'
  } finally {
    busy = false
    update()
  }
}
