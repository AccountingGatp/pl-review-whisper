import './gmail.js'
import writeExcel from 'write-excel-file/browser'
import { jsPDF } from 'jspdf'
import { autoTable } from 'jspdf-autotable'

const el = id => document.getElementById(id)
const form = el('plForm')
const period = el('period')
const output = el('plOutput')
const message = text => el('plMessage').textContent = text
const money = new Intl.NumberFormat('en-US',{minimumFractionDigits:2,maximumFractionDigits:2})
let result, revision = 0, visit = 0

function preset(){
  if(period.value === 'Custom') return
  const today = new Date()
  const months = period.value.endsWith('year') ? 12 : period.value.endsWith('quarter') ? 3 : 1
  const first = today.getMonth() - today.getMonth()%months - (period.value.startsWith('Last') ? months : 0)
  const date = (month,day) => new Date(Date.UTC(today.getFullYear(),month,day)).toISOString().slice(0,10)
  form.elements.start_date.value = date(first,1)
  form.elements.end_date.value = date(first+months,0)
}
preset()

function reset(){
  revision++
  result = null
  output.hidden = true
  el('plTable').replaceChildren()
  message('')
}
form.onchange = event => {
  if(event.target === period) preset()
  if(event.target.type === 'date') period.value = 'Custom'
  reset()
}

async function request(params){
  const response = await fetch('/api/qbo?'+params,{cache:'no-store'})
  const data = await response.json()
  if(!response.ok) throw Error(data.message || 'Unable to load report.')
  return data
}
const menu = el('classMenu')
const master = el('specifiedClasses')
let companyId, choices = []
const selectedClasses = () => choices.filter(item=>item.input.checked)

function updateClasses(){
  const selected = selectedClasses()
  master.checked = choices.length>0 && selected.length===choices.length
  master.indeterminate = selected.length>0 && !master.checked
  const label = !selected.length ? 'All classes' : selected.length===1 ? selected[0].name : selected.length+' classes'
  el('classSummary').textContent = label
  el('classSummary').setAttribute('aria-label','Class: '+label)
  el('classSummary').title = selected.map(item=>item.name).join(', ') || label
}
function setClasses(checked){
  for(const item of choices)item.input.checked = checked
  updateClasses()
  reset()
}
master.onchange = ()=>setClasses(master.checked)
el('allClasses').onclick = ()=>{
  setClasses(false)
  menu.open = false
}
document.addEventListener('click',event=>{
  if(!menu.contains(event.target))menu.open = false
})
menu.onkeydown = event=>{
  if(event.key==='Escape'){
    menu.open = false
    el('classSummary').focus()
  }
}
menu.ontoggle = ()=>{
  if(!menu.open)return
  const panel = el('classPanel')
  panel.style.left = ''
  if(panel.getBoundingClientRect().left<0) panel.style.left = '0'
}
function clearClasses(){
  menu.open = false
  choices = []
  companyId = null
  el('classOptions').replaceChildren()
  el('specifiedLabel').hidden = true
  el('classHint').textContent = 'Connect QuickBooks to see classes.'
  updateClasses()
}
async function loadClasses(current){
  el('classHint').textContent = 'Loading classes…'
  try {
    const data = await request('action=classes')
    if(current!==visit)return
    companyId = data.companyId
    choices = data.classes.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true})).map(item=>{
      const label = document.createElement('label')
      const input = document.createElement('input')
      input.type = 'checkbox'
      input.onchange = updateClasses
      label.append(input,item.name)
      el('classOptions').append(label)
      return {...item,input}
    })
    el('specifiedLabel').hidden = !choices.length
    el('classHint').textContent = choices.length ? 'Select one or more classes to combine.' : 'No active classes found.'
    updateClasses()
  } catch {
    if(current===visit)el('classHint').textContent = 'Classes unavailable. Reopen P&L Report to retry.'
  }
}

el('plLink').onclick = () => document.querySelector('[data-page="page2"]').click()
document.querySelectorAll('.nav').forEach(button => button.addEventListener('click',async()=>{
  reset()
  clearClasses()
  const current = ++visit
  if(button.dataset.page !== 'page3') return
  el('plCompany').textContent = 'Checking QuickBooks connection…'
  el('generate').disabled = true
  el('plLink').hidden = true
  try {
    const status = await request('action=status')
    if(current !== visit) return
    el('plCompany').textContent = status.companyName || status.message || 'Connect a QuickBooks company to generate reports.'
    el('plLink').hidden = !!status.verified
    if(status.connected)await loadClasses(current)
    if(current===visit)el('generate').disabled = !status.connected
  } catch {
    if(current !== visit) return
    el('plCompany').textContent = 'QuickBooks connection unavailable.'
    el('plLink').hidden = false
  }
}))

// Keep QBO's own section summaries, including the amounts on parent accounts.
function flatten(rows,depth=0,list=[]){
  for(const row of rows || []){
    const add = (cells,strong,group=false) => {
      const values = cells.map(({value},i) => i && String(value??'').trim() && Number.isFinite(Number(value)) ? Number(value) : value??'')
      list.push({values,depth,strong,group})
    }
    const header = row.Header?.ColData
    if(header) add(header,true,!!row.Rows?.Row?.length)
    if(row.ColData) add(row.ColData,false)
    flatten(row.Rows?.Row,depth+(header?1:0),list)
    if(row.Summary?.ColData) add(row.Summary.ColData,true)
  }
  return list
}
function display(value){
  return typeof value === 'number' ? money.format(value) : value
}
function render({title,subtitle,columns,rows}){
  el('plTitle').textContent = title
  el('plSubtitle').textContent = subtitle
  const table = el('plTable')
  const head = table.createTHead().insertRow()
  for(const name of columns){
    const th = document.createElement('th')
    th.textContent = name
    head.append(th)
  }
  const body = table.createTBody()
  const collapsed = new Set()
  function update(){
    let hiddenBelow = Infinity
    rows.forEach(({depth},i)=>{
      const hidden = depth > hiddenBelow
      body.rows[i].hidden = hidden
      if(!hidden) hiddenBelow = collapsed.has(i) ? depth : Infinity
    })
  }
  rows.forEach(({values,strong,group,depth},i)=>{
    const row = body.insertRow()
    if(strong) row.className = 'strong'
    columns.forEach((_,j)=>{
      const cell = row.insertCell()
      cell.textContent = display(values[j]??'')
      if(j) return
      cell.className = 'account'
      cell.style.paddingLeft = (14+depth*16)+'px'
      if(group){
        const toggle = document.createElement('button')
        toggle.onclick = ()=>{
          if(collapsed.has(i)) collapsed.delete(i)
          else collapsed.add(i)
          label()
          update()
        }
        function label(){
          toggle.setAttribute('aria-expanded',String(!collapsed.has(i)))
          toggle.textContent = (collapsed.has(i)?'▸ ':'▾ ')+values[0]
        }
        label()
        cell.replaceChildren(toggle)
      }
    })
  })
  output.hidden = false
}

form.onsubmit = async event => {
  event.preventDefault()
  reset()
  const current = revision, activeVisit = visit
  const params = new URLSearchParams(new FormData(form))
  const start = params.get('start_date'), end = params.get('end_date')
  if(start>end) return message('From must be on or before To.')
  menu.open = false
  const selected = selectedClasses()
  const classLabel = selected.length ? 'Class: '+selected.map(item=>item.name).join(', ') : ''
  if(selected.length){
    params.set('class',selected.map(item=>item.id).join(','))
    params.set('companyId',companyId)
  }
  params.set('action','profit-loss')
  el('generate').disabled = true
  message('Loading report from QuickBooks…')
  try {
    const {company,report} = await request(params)
    if(current !== revision) return
    el('plCompany').textContent = company
    const rows = flatten(report.Rows?.Row)
    const header = report.Header || {}
    if(!rows.length || header.Option?.some(o=>o.Name==='NoReportData' && String(o.Value)==='true'))
      return message('QuickBooks returned no data for this period.')
    result = {
      title:company+' — Profit and Loss',
      subtitle:[start+' to '+end,header.ReportBasis || params.get('accounting_method'),header.Currency,classLabel].filter(Boolean).join(' · '),
      filename:'Profit-and-Loss-'+start+'-'+end,
      columns:report.Columns.Column.map((col,i)=>col.ColTitle || (i?'Total':'Account')),
      rows
    }
    render(result)
    message('')
  } catch(error){
    if(current===revision) message(error.message)
  } finally {
    if(activeVisit === visit) el('generate').disabled = false
  }
}

el('plReview').onclick = () => {
  if(!result) return
  if(form.elements.summarize_column_by.value !== 'Month' || !window.reviewProfitLoss(result)){
    message('Financial Review compares months. Select Months and generate a report with at least two monthly columns.')
  }
}

async function excel({title,subtitle,filename,columns,rows}){
  const bold = value => ({value,fontWeight:'bold',backgroundColor:'#EAF4EA'})
  const data = [[bold(title)],[subtitle],columns.map(bold)]
  for(const {values,depth,strong} of rows){
    data.push(values.map((v,i)=>{
      const value = i?v:'   '.repeat(depth)+v
      const cell = strong?bold(value):{value}
      if(typeof value==='number') cell.format='#,##0.00;[Red](#,##0.00);0.00'
      return cell
    }))
  }
  await writeExcel(data,{sheet:'Profit and Loss',stickyRowsCount:3,stickyColumnsCount:1,
    columns:columns.map((_,i)=>({width:i?19:55}))}).toFile(filename+'.xlsx')
}

function pdf({title,subtitle,filename,columns,rows}){
  const doc = new jsPDF({orientation:'landscape',unit:'pt',format:'a3'})
  const lines = doc.setFontSize(10).splitTextToSize(subtitle,1130)
  autoTable(doc,{
    head:[columns],
    body:rows.map(({values,depth,strong})=>columns.map((_,i)=>({
      content:i?display(values[i]??''):'    '.repeat(depth)+values[0],
      styles:strong?{fontStyle:'bold',fillColor:'#EAF4EA'}:{}
    }))),
    margin:{top:76+12*(lines.length-1),left:25,right:25},theme:'plain',
    styles:{fontSize:8,cellPadding:4,halign:'right',overflow:'linebreak'},
    headStyles:{fillColor:'#164C42',textColor:255},
    columnStyles:{0:{halign:'left',cellWidth:205}},
    horizontalPageBreak:true,horizontalPageBreakRepeat:0,
    didDrawPage:()=>{
      doc.setFontSize(15).text(title,25,34,{maxWidth:1100})
      doc.setFontSize(10).text(lines,25,63)
    }
  })
  doc.save(filename+'.pdf')
}
for(const [id,save] of [['plExcel',excel],['plPDF',pdf]]){
  el(id).onclick = async()=>{
    try { await save(result) }
    catch { message('Download failed. Try a shorter report period.') }
  }
}
