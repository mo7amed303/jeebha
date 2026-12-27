import {mkdir,copyFile} from 'node:fs/promises';
await mkdir(new URL('./www/',import.meta.url),{recursive:true});
for(const name of ['index.html','manifest.json','icon.svg','jeebha-logo.webp','sw.js','libya.html','libya.js','libya-catalog.json']) await copyFile(new URL('../'+name,import.meta.url),new URL('./www/'+name,import.meta.url));

