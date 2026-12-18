// Local fixture only. Reproduce the shared article used by the saved grid.
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const root=require('node:path').resolve(__dirname,'..');
(async()=>{
 const browser=await chromium.launchPersistentContext('',{headless:true,executablePath:'/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',args:['--load-extension='+root,'--disable-extensions-except='+root,'--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND']});
 try{
  const page=await browser.newPage();
  const cards=Array.from({length:21},(_,i)=>'<a href="/p/card'+i+'/" style="display:inline-block;width:160px;height:140px"><img alt="sample" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a>').join('');
  await page.route('**/*',r=>r.fulfill({contentType:'text/html',body:'<main><article>'+cards+'</article></main>'}));
  await page.goto('https://www.instagram.com/test/saved/all-posts/');
  const buttons=page.locator('article a > button.coletor-ig-saved');
  await buttons.first().waitFor({timeout:4500});
  assert.equal(await buttons.count(),21);
  assert.equal(await page.locator('article .coletor-ig-all').count(),0);
  await buttons.first().click({trial:true,timeout:2000});
  console.log('21/21 saved cards with independent buttons');
 }finally{await browser.close();}
})().catch(e=>{console.error(e.message.slice(0,300));process.exitCode=1});
