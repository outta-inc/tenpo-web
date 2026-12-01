// 画面のHTMLをそのまま開く。ネットワーク・店舗への実書き込みは使わない。
const {JSDOM, VirtualConsole}=require('jsdom'), test=require('node:test'), assert=require('node:assert/strict');
const fs=require('node:fs'), path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../plan/index.html'),'utf8');
const tick=()=>new Promise(r=>setImmediate(r));
async function app() {
  const dom=new JSDOM(source,{url:'https://example.invalid/plan/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:new VirtualConsole(),beforeParse(w){
    w.scrollTo=()=>{};w.fetch=()=>Promise.reject(Error('offline'));w.matchMedia=()=>({matches:false,addEventListener(){}});
  }});
  await tick();
  const w=dom.window,d=w.document;
  const fromMenu=async()=>{w.eval('meSheet()');d.querySelector('[data-tl="tool:modes"]').click();await tick();};
  return {w,d,fromMenu,close:async()=>{await tick();w.close();}};
}
function selectExternal(d){
  d.querySelector('[data-work="booking"]').click();d.querySelector('#work_mode_host input[value=external]').click();
  d.querySelector('#work_mode_host select').value='SALON BOARD';d.querySelector('#work_mode_host button[type=submit]').click();
}
test('登録前の下書きを再表示し、同じ計画の保存内容に含める',async()=>{
  const p=await app();try {
    await p.fromMenu();assert.equal(p.d.querySelectorAll('[data-work]').length,14);
    selectExternal(p.d);await tick();
    assert.equal(p.w.eval('JSON.parse(localStorage.getItem(KEY))._workModeDraft.booking.provider'),'SALON BOARD');
    assert.equal(p.w.eval('accPayload().plan._workModeDraft.booking.mode'),'external');
    p.w.eval('closeSheet()');await p.fromMenu();assert.match(p.d.querySelector('[data-work="booking"]').textContent,/SALON BOARD/);
  }finally{await p.close();}
});
test('保存先が使えない時に下書きの成功を出さない',async()=>{
  const p=await app();try{
    await p.fromMenu();p.w.Storage.prototype.setItem=()=>{throw Error('quota')};selectExternal(p.d);await tick();
    assert.match(p.d.querySelector('#work_mode_host [role=status]').textContent,/保存できません/);
    assert.equal(p.w.eval('S._workModeDraft?.booking'),undefined);
  }finally{await p.close();}
});
test('登録済みの計画は本人が選ぶまで共有設定に書かず、同じ店舗IDだけに送る',async()=>{
  const p=await app();try{
    const calls=[];const catalog=JSON.parse(p.d.getElementById('tenpo-work-catalog').textContent);
    p.w.mockRpc=async (fn,args)=>{
      calls.push({fn,args});
      if(fn==='start_members')return {data:{members:[]}};
      if(fn==='start_get')return {data:{exists:true,store_id:'shop-a'}};
      if(fn==='work_modes_get'||fn==='work_mode_set')return {data:{store_id:'shop-a',store:'見本店',editable:true,outcome:'saved',jobs:catalog.map(x=>({...x,mode:null,provider:null,rev:0}))}};
      throw Error('unexpected '+fn);
    };
    p.w.eval("ACCU={id:'owner'};S._acc={rev:1};SB={schema:()=>({rpc:window.mockRpc})};S._workModeDraft={booking:{mode:'external',provider:'SALON BOARD'}};window.accSched=()=>{};");
    await p.fromMenu();assert.deepEqual(calls.filter(c=>c.fn!=='start_members').map(c=>c.fn),['start_get','work_modes_get']);
    p.d.querySelector('[data-work=booking]').click();assert.equal(p.d.querySelector('#work_mode_host select').value,'SALON BOARD');
    p.d.querySelector('#work_mode_host button[type=submit]').click();await tick();
    assert.equal(calls.at(-1).fn,'work_mode_set');assert.equal(calls.at(-1).args.p_store,'shop-a');assert.equal(p.w.eval('S._workModeDraft.booking'),undefined);
  }finally{await p.close();}
});
test('開店後への引継ぎからも開ける。閉じた後の遅い応答を表示しない',async()=>{
  const p=await app();try{
    p.w.eval('osSheet()');p.d.querySelector('#sheet [data-tl="tool:modes"]').click();await tick();
    assert.ok(p.d.querySelector('[data-work=shift]'));
    let resolve;p.w.mockRpc=()=>new Promise(r=>{resolve=r});
    p.w.eval("ACCU={id:'a'};S._acc={rev:1};SB={schema:()=>({rpc:window.mockRpc})};workModeSheet()");
    p.w.eval('closeSheet()');resolve({data:{exists:true,store_id:'old-shop'}});await tick();
    assert.equal(p.d.querySelector('#work_mode_host [data-work]'),null);
  }finally{await p.close();}
});
