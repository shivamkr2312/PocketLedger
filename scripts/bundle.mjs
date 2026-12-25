import {existsSync} from 'node:fs';
import {readFile,writeFile,mkdir,rm,copyFile,readdir} from 'node:fs/promises';
const assets = {};
for (const name of ['index.html','style.css','app.js']) assets[name] = await readFile('ui/'+name,'utf8');
const source = await readFile('worker/index.js','utf8');
await rm('dist',{recursive:true,force:true});
await Promise.all(['dist/server','dist/drizzle'].map(directory=>mkdir(directory,{recursive:true})));
await writeFile('dist/server/index.js', 'const ASSETS = '+JSON.stringify(assets)+';\n'+source);
if(existsSync('.openai/hosting.json')){
  await mkdir('dist/.openai',{recursive:true});
  await copyFile('.openai/hosting.json','dist/.openai/hosting.json');
}
for(const file of await readdir('drizzle'))if(file.endsWith('.sql'))await copyFile('drizzle/'+file,'dist/drizzle/'+file);
console.log("Built PocketLedger");
