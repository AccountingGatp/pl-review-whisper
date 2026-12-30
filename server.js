'use strict';
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const qbo=require('./api/qbo');
const port=Number(process.env.PORT||3000);
http.createServer(async(req,res)=>{
 const pathname=new URL(req.url,'http://localhost').pathname;
 try{
 if(pathname==='/api/qbo')return await qbo(req,res);
 if(pathname==='/api/gmail')return require('./api/gmail')(req,res);
 if(pathname==='/reports.js'){res.setHeader('Content-Type','application/javascript');return res.end(fs.readFileSync(path.join(__dirname,'public','reports.js')))}
 if(pathname==='/'||pathname==='/index.html'){res.setHeader('Content-Type','text/html; charset=utf-8');res.setHeader('Referrer-Policy','no-referrer');return res.end(fs.readFileSync(path.join(__dirname,'public','index.html')))}
 res.statusCode=404;res.end('Not found');
 }catch{res.statusCode=500;res.end('Server error')}
}).listen(port,'127.0.0.1',()=>console.log('Open http://localhost:'+port));
