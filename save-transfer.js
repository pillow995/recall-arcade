(function () {
  "use strict";
  const KEYS = Object.freeze({
    economics: "economics-recall-game-v3",
    english: "business-english-memory-game-v1",
  });
  const ROLLBACK = "recall-arcade-import-rollback-v1";
  const FORMAT = "recall-arcade-save", MAX = 2_000_000;
  const kinds = Object.keys(KEYS), owns = (o,k) => Object.prototype.hasOwnProperty.call(o,k);
  const obj = x => x !== null && typeof x === "object" && !Array.isArray(x);
  const integer = (x, lo=0, hi=Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(x) && x>=lo && x<=hi;
  const id = x => typeof x==="string" && x.length>0 && x.length<=300;
  const idArray = x => Array.isArray(x) && x.length<=10000 && x.every(id);
  const mapOf = (x, f) => obj(x) && Object.entries(x).every(([k,v]) => id(k) && f(v,k));
  function fail(msg="存档内容无效或不兼容。") { throw new Error(msg); }
  function json(raw) {
    if(typeof raw!=="string" || raw.length>MAX) fail("存档文件太大或不是有效文本。");
    return JSON.parse(raw,(k,v)=> {
      if(["__proto__","constructor","prototype"].includes(k))fail();
      return v;
    });
  }
  function validRun(r) {
    if(!obj(r) || !["level","review","final","priority","priority-review","outline"].includes(r.mode))return false;
    return idArray(r.ids) && r.ids.length>0 && r.ids.length<=(r.mode==="outline"?180:24) && new Set(r.ids).size===r.ids.length
      && integer(r.at,0,r.ids.length-1) && (r.level===null || integer(r.level,0,5))
      && (r.mode!=="outline" || (r.level===null && integer(r.studyChapter,0,9)
        && integer(r.studyStars,0,4) && ["fill","choice","write","mistakes"].includes(r.format)
        && Array.isArray(r.draft) && r.draft.every(x=>typeof x==="string") && typeof r.revealed==="boolean"
        && r.ids.every(x=>/^(fill|choice|write):/.test(x) && (r.format==="mistakes" || x.startsWith(r.format+":")))))
      && (r.chapter===undefined || r.chapter===null || integer(r.chapter,12,14))
      && Array.isArray(r.orders) && r.orders.length===r.ids.length
      && r.orders.every(o=>Array.isArray(o) && o.length===4 && new Set(o).size===4 && o.every(n=>integer(n,0,3)))
      && Array.isArray(r.answers) && [r.at,r.at+1].includes(r.answers.length) && r.answers.every(n=>integer(n,0,3));
  }
  function validate(k,v){
    if(!obj(v))fail();
    if(k==="economics"){
      if(!idArray(v.seen) || !idArray(v.missed) || !mapOf(v.best,(x,key)=>/^[0-5]$/.test(key)&&integer(x,0,10))
       || !(v.finalBest===null||integer(v.finalBest,0,24)) || !(v.active===null||validRun(v.active)))fail("经济思想存档格式不兼容。");
    }else if(k==="english"){
      const last=x=>x===null || typeof x==="string" || integer(x) || (Array.isArray(x)&&x.every(y=>typeof y==="string"));
      if(!integer(v.xp)||!integer(v.attempts)||!mapOf(v.cards,x=>obj(x)&&integer(x.times)&&integer(x.correctRun))
        ||!mapOf(v.errors,x=>obj(x)&&integer(x.misses)&&integer(x.clean)&&last(x.last))
        ||!mapOf(v.best,x=>integer(x,0,3))
        ||(v.workbook!==undefined && !mapOf(v.workbook,x=>obj(x)&&typeof x.text==="string"&&Array.isArray(x.checks)&&x.checks.every(n=>integer(n,0,100))))
        ||!Array.isArray(v.exams)||v.exams.length>20||!v.exams.every(x=>obj(x)&&integer(x.correct,0,20)&&integer(x.percent,0,100)&&integer(x.at)))
        fail("商务英语存档格式不兼容。");
    }else fail();
    return v;
  }
  function capture(store) {
    const games={};
    for(const k of kinds){
      const raw=store.getItem(KEYS[k]);
      if(raw!==null) games[k]=validate(k,json(raw));
    }
    return games;
  }
  function serialize(store) {
    const games=capture(store);
    if(!Object.keys(games).length)fail("本机暂时没有学习进度，请先完成一道题再导出。");
    return JSON.stringify({format:FORMAT,version:1,exportedAt:new Date().toISOString(),games},null,2);
  }
  function parse(raw){
    let f;try{f=json(raw);}catch(e){fail("无法读取存档：请选择本游戏导出的 JSON 文件或完整存档文本。");}
    if(!obj(f)||f.format!==FORMAT||f.version!==1||!obj(f.games)||!Object.keys(f.games).length
      ||Object.keys(f.games).some(k=>!owns(KEYS,k))||typeof f.exportedAt!=="string"||!Number.isFinite(Date.parse(f.exportedAt)))fail("不是支持的背诵闯关存档。");
    for(const k of Object.keys(f.games))validate(k,f.games[k]);
    return f;
  }
  function readSlots(store){
    return Object.fromEntries(kinds.map(k=>[k,store.getItem(KEYS[k])]));
  }
  function put(store,k,v){if(v===null)store.removeItem(k);else store.setItem(k,v);}
  function commit(store,newSlots) {
    const prev=readSlots(store), oldBackup=store.getItem(ROLLBACK);
    // Backup must be durable before touching any game keys.
    store.setItem(ROLLBACK,JSON.stringify({version:1,at:new Date().toISOString(),slots:prev}));
    try {
      for(const k of kinds)if(owns(newSlots,k))put(store,KEYS[k],newSlots[k]);
    }catch(e){
      try{
        for(const k of kinds)put(store,KEYS[k],prev[k]);
        put(store,ROLLBACK,oldBackup);
      }catch{
        fail("导入中断，自动备份仍在。请不要关闭网页，尝试撤销导入。");
      }
      fail("浏览器存储不足或禁止写入，导入已取消，原进度已保留。");
    }
  }
  function apply(store,backup){
    const checked=parse(JSON.stringify(backup));
    commit(store,Object.fromEntries(Object.entries(checked.games).map(([k,v])=>[k,JSON.stringify(v)])));
  }
  function getRollback(store){
    const raw=store.getItem(ROLLBACK);
    if(!raw)return null;
    try{
      const b=json(raw);
      if(!obj(b)||b.version!==1||!obj(b.slots)||!kinds.every(k=>owns(b.slots,k)&&(b.slots[k]===null||typeof b.slots[k]==="string")))return null;
      return b;
    }catch{return null;}
  }
  function undo(store){
    const b=getRollback(store);
    if(!b)fail("没有可恢复的导入前备份。");
    commit(store,b.slots);
  }
  function summary(games) {
    return kinds.filter(k=>owns(games,k)).map(k=>{
      const s=games[k];
      return k==="economics"
        ? "经济思想：已练 "+s.seen.length+" 题，错题 "+s.missed.length+" 道"+(s.active?"，含进行中的关卡":"")
        : "商务英语：经验 "+s.xp+"，已答 "+s.attempts+" 次，错题 "+Object.keys(s.errors).length+" 道，已交卷 "+s.exams.length+" 次"+(s.workbook?"，合订本草稿 "+Object.keys(s.workbook).length+" 项":"");
    }).join("；");
  }
  const api={KEYS,ROLLBACK,capture,serialize,parse,apply,undo,getRollback,summary};
  if(typeof module==="object"&&module.exports)module.exports=api;
  if(typeof document!=="undefined"){
    const el=id=>document.getElementById(id);
    const panel=el("transfer-panel");
    if(!panel)return;
    let pending=null;
    const msg=(s,err=false)=>{el("transfer-status").textContent=s;el("transfer-status").classList.toggle("error",err);};
    function refresh(){
      try{
        const games=capture(localStorage);
        el("transfer-current").textContent=summary(games)||"本机还没有学习记录。";
        const b=getRollback(localStorage);el("transfer-undo").hidden=!b;
        el("transfer-undo").textContent="撤销最近一次导入 / 恢复上次备份";
      }catch(e){el("transfer-current").textContent="无法读取本机存档："+e.message;}
    }
    function guard(fn){return async e=>{try{await fn(e);}catch(err){msg(err.message||"操作失败，请稍后重试。",true);}};}
    function preview(raw){
      pending=null;el("transfer-preview").hidden=true;
      pending=parse(raw);
      el("transfer-info").textContent="存档时间："+new Date(pending.exportedAt).toLocaleString("zh-CN")+"。"+summary(pending.games)+"。将替换此文件所含游戏的本机进度；未包含的游戏不受影响。";
      el("transfer-preview").hidden=false;
      msg("已检查存档。确认前请关闭其他正在运行的游戏标签页。");
    }
    el("transfer-export").addEventListener("click",guard(()=>{
      const content=serialize(localStorage);
      const blob=new Blob([content],{type:"application/json;charset=utf-8"});
      const url=URL.createObjectURL(blob), a=document.createElement("a");
      a.href=url;a.download="背诵闯关存档-"+new Date().toLocaleDateString("sv-SE")+".json";
      document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      msg("已生成存档文件。发送到新设备，再打开本站选择“导入存档”。");
    }));
    el("transfer-import").addEventListener("click",()=>el("transfer-file").click());
    el("transfer-file").addEventListener("change",guard(async e=>{
      const file=e.target.files[0];e.target.value="";
      if(!file)return;
      pending=null;el("transfer-preview").hidden=true;
      if(file.size>MAX)fail("存档文件超过 2 MB。");
      await preview(await file.text());
    }));
    el("transfer-copy").addEventListener("click",guard(async()=>{
      const text=serialize(localStorage), area=el("transfer-text");
      area.value=text;area.focus();area.select();
      try{await navigator.clipboard.writeText(text);msg("存档文本已复制。");}
      catch{msg("已选中完整存档文本，请长按或使用复制快捷键。");}
    }));
    el("transfer-read").addEventListener("click",guard(()=>preview(el("transfer-text").value.trim())));
    el("transfer-confirm").addEventListener("click",guard(()=>{
      if(!pending)return;
      apply(localStorage,pending);
      pending=null;el("transfer-preview").hidden=true;el("transfer-text").value="";
      msg("导入成功！打开两款游戏即可继续，上一次进度已备份。");refresh();
    }));
    el("transfer-cancel").addEventListener("click",()=>{pending=null;el("transfer-preview").hidden=true;msg("已取消，当前进度没有变化。");});
    el("transfer-undo").addEventListener("click",guard(()=>{
      if(!window.confirm("恢复导入前的本机进度？目前的进度也会保留为上次备份。请先关闭其他游戏标签页。"))return;
      undo(localStorage);pending=null;el("transfer-preview").hidden=true;msg("已恢复之前的本机进度。");refresh();
    }));
    window.addEventListener("pageshow",refresh);
    window.addEventListener("storage",refresh);
    refresh();
  }
})();
