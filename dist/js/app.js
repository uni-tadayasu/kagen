(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const all = selector => [...document.querySelectorAll(selector)];
  const K = window.Kagen;
  const clone = value => JSON.parse(JSON.stringify(value));
  const STATES = ['idle','walk','jump','crouch','light','heavy','special','super','hurt','guard','ko'];
  const STATE_NAMES = {idle:'待機',walk:'歩行',jump:'ジャンプ',crouch:'しゃがみ',light:'弱攻撃',heavy:'強攻撃',special:'必殺技',super:'超必殺技',hurt:'被弾',guard:'ガード',ko:'ダウン'};
  const keyMaps = [
    {KeyA:'left',KeyD:'right',KeyW:'up',KeyS:'down',KeyJ:'light',KeyK:'heavy',KeyL:'special',KeyI:'super',KeyH:'guard'},
    {ArrowLeft:'left',ArrowRight:'right',ArrowUp:'up',ArrowDown:'down',Numpad1:'light',Numpad2:'heavy',Numpad3:'special',Numpad5:'super',Numpad0:'guard'}
  ];
  let characters=[], stages=[], engine, renderer, activeTarget=0, mode='cpu', difficulty='normal', selected=['ren','shion'], stageId='training-grid';
  let paused=false, modalWasPaused=false, sound=false, audioCtx=null, keys=new Set(), touch=new Set(), lastFrame=0, accumulator=0, toastTimer=0, starting=false;
  let editorCharacter=null, editorExistingId=null, editorModel=null, editorEffectImage='', editorClips=[], editorReport=[], previewCharacter=null, previewVersion=0, previewSignature='', previewStart=0;
  let stageData='', imagePreview=null, effectPreviewImage=null, effectLoadKey='', modelRequest=0;
  let editorSession=0, editorRequiresModel=true, modelLoading=false, modelFileError='', previewLoading=false, previewLoadError='', previewFighter=null;
  let editorEffects={}, editorEffectTarget='all', effectRequest=0, effectLoading=false, effectFileError='', stageRequest=0, stageLoading=false, stageSaving=false, lastHud=0, matchVersion=0;
  const previewProjectile={x:170,y:50,vx:1,radius:16,type:'special'};
  const reducedMotion=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function showToast(message,error=false) { const el=$('toast'); el.textContent=message; el.classList.toggle('error',error); el.hidden=false; clearTimeout(toastTimer); toastTimer=setTimeout(()=>el.hidden=true,error?7500:4200); }
  function reportError(id,error) { const el=$(id); el.textContent=error && error.message || String(error); el.hidden=false; }
  function download(data,filename) {const blob=data instanceof Blob?data:new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);}
  function readData(file,mime) {return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(mime?String(reader.result).replace(/^data:[^;]*;/,'data:'+mime+';'):String(reader.result));reader.onerror=()=>reject(new Error('ファイルを読み取れませんでした。'));reader.readAsDataURL(file);});}
  function loadImage(data) {return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('画像を読み取れません。PNGまたはWebPで書き出してください。'));image.src=data;});}
  function newId(prefix) {return prefix+'-'+Date.now().toString(36)+'-'+Math.random().toString(36).slice(2,7);}
  function cleanName(filename) {return filename.replace(/\.[^.]+$/,'').replace(/[_-]+/g,' ').slice(0,32) || 'MY FIGHTER';}
  function preferences() {try{localStorage.setItem('kagen:preferences:v1',JSON.stringify({mode,difficulty,selected,stageId,sound,dummyBehavior:$('dummy-behavior').value,hitboxes:$('show-hitboxes').checked}));}catch(_){}}
  function restorePreferences() {try{const s=JSON.parse(localStorage.getItem('kagen:preferences:v1')||'{}');if(['cpu','training','local'].includes(s.mode))mode=s.mode;if(['easy','normal','hard'].includes(s.difficulty))difficulty=s.difficulty;if(Array.isArray(s.selected)&&s.selected.length===2)selected=s.selected;if(typeof s.stageId==='string')stageId=s.stageId;sound=s.sound===true;if(['idle','guard','cpu'].includes(s.dummyBehavior))$('dummy-behavior').value=s.dummyBehavior;$('show-hitboxes').checked=s.hitboxes===true;}catch(_){}}
  function populateSelect(el,items,value) {el.replaceChildren();for(const item of items){const o=document.createElement('option');o.value=item.id;o.textContent=item.name+(item.label?' / '+item.label:'');el.append(o);}el.value=value;}
  function refreshContent() {
    characters=K.Content.getCharacters();stages=K.Content.getStages();
    selected=selected.map((id,i)=>characters.some(c=>c.id===id)?id:characters[Math.min(i,characters.length-1)].id);
    if(!stages.some(s=>s.id===stageId))stageId=stages[0].id;
    populateSelect($('player-select'),characters,selected[0]);populateSelect($('opponent-select'),characters,selected[1]);populateSelect($('stage-select'),stages,stageId);
    renderRoster();renderLibrary();preferences();
  }
  function currentConfig(){return{p1:characters.find(c=>c.id===selected[0]),p2:characters.find(c=>c.id===selected[1]),stage:stages.find(s=>s.id===stageId),mode,difficulty,roundTime:60,roundsToWin:2,trainingBehavior:$('dummy-behavior').value,onEvent:gameEvent};}
  function resetGame(start=false) {
    matchVersion++;keys.clear();touch.clear();paused=false;accumulator=0;
    if(engine)engine.resetMatch(currentConfig());else engine=new K.Engine(currentConfig());
    $('pause-overlay').hidden=true;$('result-overlay').hidden=true;$('idle-overlay').hidden=false;
    $('stage-top-name').textContent=engine.stage.name;
    updateModeUI();updateHUD();drawStageThumbnail();
    for(const c of [engine.fighters[0].data,engine.fighters[1].data]) if(c.model)K.Models.loadCharacter(c).catch(e=>showToast(c.name+'：'+e.message,true));
    if(start)startMatch();
  }
  async function startMatch(){
    if(starting||document.querySelector('dialog[open]'))return;starting=true;const version=matchVersion;
    try{if(sound)enableAudio();$('start-match').disabled=true;await Promise.all(engine.fighters.filter(f=>f.data.model).map(f=>K.Models.loadCharacter(f.data)));if(version!==matchVersion||document.querySelector('dialog[open]'))return;engine.start();paused=false;keys.clear();touch.clear();$('idle-overlay').hidden=true;$('pause-overlay').hidden=true;$('result-overlay').hidden=true;$('game-shell').focus({preventScroll:true});}
    catch(e){if(version===matchVersion)showToast('モデルの表示を確認してください：'+e.message,true);}finally{starting=false;$('start-match').disabled=false;}
  }
  function updateModeUI(){
    all('[data-mode]').forEach(b=>{const active=b.dataset.mode===mode;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
    all('[data-level]').forEach(b=>{const active=b.dataset.level===difficulty;b.classList.toggle('active',active);b.setAttribute('aria-pressed',String(active));});
    $('difficulty-block').hidden=mode==='local';$('training-options').hidden=mode!=='training';$('training-readout').hidden=mode!=='training';$('reset-position').hidden=mode!=='training';
    $('mode-status').textContent={cpu:'CPU MATCH',training:'TRAINING',local:'LOCAL VERSUS'}[mode];$('difficulty-status').textContent=mode==='training'?'体力自動回復 / 時間無制限':(mode==='cpu'?difficulty.toUpperCase()+' / ':'')+'2本先取';
    $('p2-badge').textContent=mode==='local'?'2P':mode==='training'?'DUMMY':'CPU';$('target-opponent').textContent=mode==='local'?'2P':'CPU';$('opponent-type-label').textContent=mode==='local'?'2P':mode==='training'?'DUMMY':'CPU';
    $('start-label').textContent=mode==='training'?'トレーニングをはじめる':mode==='local'?'2人対戦をはじめる':'対戦をはじめる';
    $('sound-toggle').setAttribute('aria-pressed',String(sound));$('sound-toggle').setAttribute('aria-label',sound?'サウンドをオフにする':'サウンドをオンにする');$('sound-toggle').style.color=sound?'var(--lime)':'';
    $('pause-button').firstChild.textContent=paused?'再開 ':'一時停止 ';
    preferences();
  }
  function setMode(value){if(mode===value)return;mode=value;resetGame();renderRoster();}
  function selectCharacter(id,target=activeTarget){selected[target]=id;populateSelect($(target===0?'player-select':'opponent-select'),characters,id);renderRoster();resetGame();preferences();}
  function renderRoster(){
    const roster=$('roster');roster.replaceChildren();
    for(const c of characters){
      const button=document.createElement('button');button.className='fighter-card';button.classList.toggle('selected-p1',selected[0]===c.id);button.classList.toggle('selected-p2',selected[1]===c.id);button.setAttribute('aria-label',c.name+'を'+(activeTarget===0?'1P':'対戦相手')+'に選択');
      const canvas=document.createElement('canvas');canvas.width=220;canvas.height=220;
      const tag=document.createElement('span');tag.className='card-tag';tag.textContent=selected[0]===c.id?(selected[1]===c.id?'1P + '+(mode==='local'?'2P':'CPU'):'1P SELECTED'):selected[1]===c.id?(mode==='local'?'2P SELECTED':'CPU SELECTED'):c.model?'GLB FIGHTER':'FIGHTER';tag.classList.toggle('enemy',selected[1]===c.id&&selected[0]!==c.id);
      const info=document.createElement('span');info.className='card-info';const name=document.createElement('strong');name.textContent=c.name;const label=document.createElement('small');label.textContent=c.label||'CUSTOM FIGHTER';info.append(name,label);button.append(canvas,tag,info);button.addEventListener('click',()=>selectCharacter(c.id));roster.append(button);
      K.Renderer.renderPortrait(canvas,c,{background:false});
    }
    const add=document.createElement('button');add.className='roster-add';add.innerHTML='<span>＋</span>ファイターを追加<small>GLB / KAGEN DATA</small>';add.addEventListener('click',()=>openCharacterEditor());roster.append(add);
  }
  function drawStageThumbnail(){if(!renderer||!engine)return;const cv=$('stage-thumbnail'),ctx=cv.getContext('2d');ctx.save();ctx.scale(cv.width/1280,cv.height/720);renderer.drawStage(ctx,engine.stage,0,true);ctx.restore();if(engine.stage.visual&&engine.stage.visual.image)loadImage(engine.stage.visual.image).then(()=>{if(engine.stage.id===stageId){ctx.save();ctx.scale(cv.width/1280,cv.height/720);renderer.drawStage(ctx,engine.stage,0,true);ctx.restore();}}).catch(()=>{});}
  function gameEvent(event){if(sound)playSound(event.type);}
  function enableAudio(){try{if(!audioCtx)audioCtx=new(window.AudioContext||window.webkitAudioContext)();if(audioCtx.state==='suspended')audioCtx.resume();}catch(_){sound=false;}}
  function playSound(type){
    if(!audioCtx||audioCtx.state!=='running')return;
    const config={hit:[115,.12,'sawtooth',.065],block:[460,.065,'triangle',.035],attack:[220,.05,'triangle',.025],projectile:[560,.22,'sine',.05],jump:[330,.09,'sine',.025],fight:[660,.19,'square',.035],ko:[110,.55,'sawtooth',.06],round:[440,.15,'triangle',.035],match:[880,.35,'triangle',.045]}[type];
    if(!config)return;try{const now=audioCtx.currentTime,osc=audioCtx.createOscillator(),gain=audioCtx.createGain();osc.type=config[2];osc.frequency.setValueAtTime(config[0],now);osc.frequency.exponentialRampToValueAtTime(Math.max(40,config[0]*(type==='projectile'?.3:.5)),now+config[1]);gain.gain.setValueAtTime(config[3],now);gain.gain.exponentialRampToValueAtTime(.001,now+config[1]);osc.connect(gain);gain.connect(audioCtx.destination);osc.start(now);osc.stop(now+config[1]);}catch(_){}
  }
  function updateHUD(){
    if(!engine)return;
    engine.fighters.forEach((f,i)=>{const id='p'+(i+1);$(id+'-name').textContent=f.data.name;$(id+'-life').style.transform='scaleX('+Math.max(0,f.hp/f.maxHp)+')';$(id+'-life-label').textContent=Math.ceil(f.hp)+' / '+f.maxHp;$(id+'-power').style.width=f.power+'%';$(id+'-power').parentElement.classList.toggle('full',f.power>=99.5);$(id+'-power-label').textContent=f.power>=99.5?'MAX':Math.floor(f.power)+'%';[...$(id+'-wins').children].forEach((n,j)=>n.classList.toggle('won',j<f.wins));const combo=$(id+'-combo');combo.hidden=f.combo<2||f.comboTimer<=0;if(!combo.hidden){combo.textContent=f.combo+' HITS';const s=document.createElement('span');s.textContent='COMBO';combo.append(s);}});
    $('timer').textContent=Number.isFinite(engine.time)?Math.max(0,Math.ceil(engine.time)).toString().padStart(2,'0'):'∞';$('round-label').textContent=mode==='training'?'TRAINING':'ROUND '+String(engine.round).padStart(2,'0');
    const message=$('game-message');message.hidden=!['intro','roundover'].includes(engine.phase)||paused;message.textContent=engine.message;
    if(engine.phase==='matchover'){$('result-overlay').hidden=false;$('game-message').hidden=true;const winner=engine.fighters[engine.winner];$('result-title').textContent=mode==='local'?(engine.winner===0?'1P WINS':'2P WINS'):engine.winner===0?'YOU WIN':'TRY AGAIN';$('result-detail').textContent=winner?winner.data.name+' WINS · '+engine.fighters[0].wins+' — '+engine.fighters[1].wins:'';}
    if(mode==='training'){$('training-damage').textContent='DAMAGE '+(engine.trainingStats.comboDamage||0);$('training-combo').textContent='MAX COMBO '+(engine.trainingStats.maxCombo||0);}
  }
  function setPaused(value){if(!engine||engine.phase==='idle'||engine.phase==='matchover')return;paused=value;keys.clear();touch.clear();$('pause-overlay').hidden=!value;updateModeUI();}
  function inputFor(index){const result={};for(const [code,action]of Object.entries(keyMaps[index]))if(keys.has(code))result[action]=true;if(index===0)for(const action of touch)result[action]=true;
    let pads=[];try{pads=navigator.getGamepads?[...navigator.getGamepads()].filter(Boolean):[];}catch(_){}const pad=pads[index];
    if(pad&&pad.mapping==='standard'){const down=n=>!!pad.buttons[n]&&pad.buttons[n].pressed;result.left ||=pad.axes[0]<-.25||down(14);result.right ||=pad.axes[0]>.25||down(15);result.up ||=pad.axes[1]<-.5||down(12);result.down ||=pad.axes[1]>.5||down(13);result.light ||=down(0);result.heavy ||=down(1);result.special ||=down(2);result.super ||=down(3);result.guard ||=down(4)||down(6);}
    return result;
  }
  function loop(now){
    const dt=lastFrame?Math.min((now-lastFrame)/1000,.06):0;lastFrame=now;
    if(engine){if(!paused&&!document.querySelector('dialog[open]')){accumulator+=dt;const p1=inputFor(0),p2=inputFor(1);let steps=0;while(accumulator>=1/60&&steps++<5){engine.step(1/60,p1,p2);accumulator-=1/60;}}else accumulator=0;renderer.render(engine,{reducedMotion,showHitboxes:$('show-hitboxes').checked&&mode==='training',paused});if(now-lastHud>=100){updateHUD();lastHud=now;}}
    if($('character-dialog').open)drawEditorPreview(now/1000);
    requestAnimationFrame(loop);
  }
  function openDialog(id){if(document.querySelector('dialog[open]'))document.querySelector('dialog[open]').close();modalWasPaused=paused;if(engine&&engine.phase!=='idle'&&engine.phase!=='matchover')paused=true;keys.clear();touch.clear();$(id).showModal();}
  function onDialogClose(event){if(event?.target?.id==='character-dialog'){editorSession++;modelRequest++;effectRequest++;previewVersion++;modelLoading=false;effectLoading=false;previewLoading=false;clearTimeout(previewDebounce);previewFighter=null;}if(event?.target?.id==='stage-dialog'){stageRequest++;stageLoading=false;}keys.clear();touch.clear();if(document.querySelector('dialog[open]'))return;if(engine&&engine.phase!=='idle'&&engine.phase!=='matchover'){paused=true;$('pause-overlay').hidden=false;}else paused=modalWasPaused;updateModeUI();}
  function renderReport(items){const el=$('model-analysis');el.replaceChildren();const title=document.createElement('b');title.textContent='✧ KAGEN ASSIST';el.append(title);for(const item of items){const p=document.createElement('p');p.className=item.level||'';p.textContent=(item.level==='review'?'要確認 · ':item.level==='error'?'確認 · ':'✓ ')+item.text;el.append(p);}const foot=document.createElement('small');foot.textContent='端末内の分類AI＋構造解析。動きはプレビューで確認できます。';el.append(foot);}
  function buildMotionMapping(motions={}){const root=$('motion-mapping');root.replaceChildren();for(const state of STATES){const label=document.createElement('label');label.textContent=STATE_NAMES[state];const select=document.createElement('select');select.dataset.motion=state;const auto=document.createElement('option');auto.value='';auto.textContent='自動 / 基本モーション';select.append(auto);for(const name of editorClips){const o=document.createElement('option');o.value=name;o.textContent=name;select.append(o);}select.value=motions[state]||'';select.addEventListener('change',schedulePreview);label.append(select);root.append(label);}}
  function simpleObject(){
    const value={name:$('char-name').value,health:Number($('char-health').value),speed:Number($('char-speed').value),power:Number($('char-power').value),height:Number($('char-height').value),rotation:Number($('char-rotation').value),effect:$('effect-preset').value,effectColor:$('effect-color').value,jump:editorCharacter?.stats?.jump||850,defense:editorCharacter?.stats?.defense||1};
    for(const kind of ['light','heavy','special','super']){const move=editorCharacter?.moves?.[kind]||{};value[kind+'Name']=move.name||'';value[kind+'Damage']=move.damage||0;}
    return value;
  }
  function syncSimpleCode(){$('simple-code').value=JSON.stringify(simpleObject(),null,2);}
  function getEffect(){const effect={preset:$('effect-preset').value,color:$('effect-color').value,columns:Number($('effect-columns').value),rows:Number($('effect-rows').value),fps:Number($('effect-fps').value),scale:Number($('effect-scale').value)};if(editorEffectImage)effect.image=editorEffectImage;return effect;}
  function commitEditorEffect(){const effect=getEffect();for(const key of editorEffectTarget==='all'?['special','super','hit']:[editorEffectTarget])editorEffects[key]=clone(effect);}
  function loadEffectFields(effect={}){
    $('effect-preset').value=effect.preset||'energy';$('effect-color').value=effect.color||editorCharacter?.colors?.accent||'#c5f564';$('effect-columns').value=effect.columns||1;$('effect-rows').value=effect.rows||1;$('effect-fps').value=effect.fps||24;$('effect-scale').value=effect.scale||1;editorEffectImage=effect.image||'';effectLoadKey='';$('effect-file').value='';
    $('effect-file-status').textContent=editorEffectImage?'保存済みエフェクト画像を使用中':'画像がなくても高品質なプリセットを使用できます。';
  }
  function changeEffectTarget(){commitEditorEffect();effectRequest++;effectLoading=false;effectFileError='';editorEffectTarget=$('effect-target').value;loadEffectFields(editorEffects[editorEffectTarget==='all'?'special':editorEffectTarget]);schedulePreview();}
  function buildEditorCharacter(preview=false){
    const c=clone(editorCharacter||K.Content.characterTemplate().character);c.id=editorExistingId||editorCharacter.id;c.name=$('char-name').value.trim()||'MY FIGHTER';c.label=$('char-label').value.trim()||'オリジナルファイター';c.stats={...c.stats,health:Number($('char-health').value),speed:Number($('char-speed').value),power:Number($('char-power').value)};
    c.colors={...c.colors,accent:$('effect-color').value};
    if(editorModel){const motions={};all('[data-motion]').forEach(el=>{if(el.value)motions[el.dataset.motion]=el.value;});c.model={...editorModel,height:Number($('char-height').value),rotation:Number($('char-rotation').value),autoRig:$('auto-rig').checked,autoMotion:$('auto-motion').checked,motions};delete c.visual;delete c.sprites;}else delete c.model;
    commitEditorEffect();c.effects=clone(editorEffects);
    if(preview)c.id='preview-'+(editorExistingId||c.id);
    return c;
  }
  function openCharacterEditor(character){
    $('character-error').hidden=true;editorSession++;modelRequest++;effectRequest++;previewVersion++;previewSignature='';effectLoadKey='';modelLoading=false;effectLoading=false;previewLoading=false;modelFileError='';effectFileError='';previewLoadError='';previewCharacter=null;previewFighter=null;editorRequiresModel=!character||!!character.model;$('save-character').disabled=false;clearTimeout(previewDebounce);
    const isBuiltin=character&&K.Content.builtInCharacters.some(c=>c.id===character.id);
    editorExistingId=character&&!isBuiltin?character.id:null;
    editorCharacter=clone(character||K.Content.characterTemplate().character);if(!editorExistingId)editorCharacter.id=newId('fighter');
    editorModel=editorCharacter.model?clone(editorCharacter.model):null;editorClips=editorModel?.clips||[];
    $('character-form').reset();$('character-dialog-title').textContent=character?'キャラクター・技を設定':'GLBキャラクターを導入';$('save-character').textContent=editorExistingId?'変更を保存':isBuiltin?'カスタム版として追加':'キャラクターを追加';
    $('char-name').value=character?character.name+(isBuiltin?' CUSTOM':''):'';$('char-label').value=character?.label||'';
    $('char-health').value=editorCharacter.stats?.health||1000;$('char-speed').value=editorCharacter.stats?.speed||310;$('char-power').value=editorCharacter.stats?.power||1;
    $('char-height').value=editorModel?.height||220;$('char-rotation').value=editorModel?.rotation||0;$('auto-rig').checked=editorModel?.autoRig!==false;$('auto-motion').checked=editorModel?.autoMotion!==false;
    editorEffects=clone(editorCharacter.effects||{});editorEffectTarget=character?'special':'all';$('effect-target').value=editorEffectTarget;loadEffectFields(editorEffects.special||{});
    $('model-file-label').textContent=editorModel?'保存済みGLBを使用中':'GLBモデルを選択';
    buildMotionMapping(editorModel?.motions||{});syncSimpleCode();editorReport=editorModel?[{level:'ok',text:'保存済みGLBを読み込みます。'},{level:'review',text:'左右の向きと各動作を確認してください。'}]:[{level:'ok',text:'GLBを選ぶとサイズ・骨格・モーションを解析します。'},{level:'review',text:'自動骨格は人型のT・Aポーズに適しています。'}];renderReport(editorReport);
    openDialog('character-dialog');refreshEditorPreview();
  }
  let previewDebounce=0;
  function schedulePreview(){clearTimeout(previewDebounce);previewDebounce=setTimeout(()=>{syncSimpleCode();refreshEditorPreview();},180);}
  async function refreshEditorPreview(){
    if(!$('character-dialog').open)return false;
    const version=++previewVersion;previewLoadError='';previewLoading=false;
    try{const c=buildEditorCharacter(true);previewCharacter=c;previewFighter=null;previewStart=performance.now()/1000;
      if(c.model){previewLoading=true;await K.Models.loadCharacter(c);if(version!==previewVersion)return false;const info=K.Models.getInfo?.(c.id);const report=editorReport.slice();if(info?.autoRigApplied)report.push({level:'ok',text:'人型の簡易骨格と頂点の追従を生成しました。'});if(info?.proceduralMotion)report.push({level:'ok',text:'基本モーションを適用しました。'});if(info?.warning)report.push({level:'review',text:String(info.warning)});renderReport(report);}return true;
    }catch(e){if(version===previewVersion){previewLoadError=e.message;renderReport([...editorReport,{level:'error',text:e.message}]);}return false;}
    finally{if(version===previewVersion)previewLoading=false;}
  }
  function drawEditorPreview(time){
    const cv=$('model-preview'),ctx=cv.getContext('2d');ctx.clearRect(0,0,480,480);ctx.fillStyle='#102020';ctx.fillRect(0,0,480,480);ctx.strokeStyle='#2d463b';ctx.lineWidth=1;
    for(let x=0;x<=480;x+=40){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,480);ctx.stroke();}for(let y=0;y<=480;y+=40){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(480,y);ctx.stroke();}
    ctx.fillStyle='#b8ef66';ctx.globalAlpha=.3;ctx.fillRect(45,420,390,1);ctx.globalAlpha=1;
    if(previewCharacter){
      const state=$('preview-motion').value,attackState=['light','heavy','special','super'].includes(state),duration=attackState?.85:1.6,clock=Math.max(0,time-previewStart),repeats=attackState||['jump','ko','hurt'].includes(state),elapsed=repeats?clock%duration:clock,cycle=repeats?Math.floor(clock/duration):0;
      if(!previewFighter||previewFighter.data!==previewCharacter)previewFighter={data:previewCharacter,index:99,x:240,y:420,width:64,height:208,hp:1000,maxHp:1000,power:100,state:'',stateTime:0,attack:null,_cycle:-1};
      const f=previewFighter;
      if(f.state!==state||f._cycle!==cycle){f.state=state;f._cycle=cycle;f.attack=attackState?{kind:state,elapsed:0,startup:.15,active:.18,recovery:.32,total:.65}:null;}
      Object.assign(f,{direction:Number($('preview-direction').value),stateTime:elapsed,height:previewCharacter.model?.height||208,vx:state==='walk'?200:0,vy:0,grounded:state!=='jump',crouching:state==='crouch',y:420});
      if(f.attack)f.attack.elapsed=Math.min(elapsed,.65);if(state==='jump')f.y-=Math.sin(elapsed/duration*Math.PI)*55;
      if(typeof renderer.drawFighter==='function')renderer.drawFighter(ctx,f,time,{reducedMotion:false});else if(previewCharacter.model)K.Models.draw(ctx,f,time);
    }
    drawEffectPreview(time);
  }
  function drawEffectPreview(time){
    const cv=$('effect-preview'),ctx=cv.getContext('2d'),e=getEffect();ctx.clearRect(0,0,cv.width,cv.height);ctx.fillStyle='#0a1616';ctx.fillRect(0,0,cv.width,cv.height);
    if(!renderer)return;
    if(editorEffectTarget==='hit')renderer.drawEffect(ctx,{x:170,y:50,type:'hit',time:time%1,life:1},e);
    else{previewProjectile.type=editorEffectTarget==='super'?'super':'special';previewProjectile.radius=editorEffectTarget==='super'?20:16;renderer.drawProjectile(ctx,previewProjectile,time,false,e);}
  }
  async function onModelFile(file){
    if(!file)return;const request=++modelRequest;modelLoading=true;modelFileError='';previewLoadError='';editorRequiresModel=true;editorModel=null;editorClips=[];previewCharacter=null;previewFighter=null;previewVersion++;buildMotionMapping();$('character-error').hidden=true;$('model-file-label').textContent='GLBを解析中…';
    try{
      if(!/\.glb$/i.test(file.name))throw new Error('GLB形式のファイルを選択してください。');if(file.size>25*1024*1024)throw new Error('GLBは25MB以下にしてください。');
      const buffer=await file.arrayBuffer();if(request!==modelRequest)return;const analysis=K.Assist?await K.Assist.analyzeModel(buffer,file.name):null;
      const errors=analysis?.report?.filter(r=>r.level==='error');if(errors?.length)throw new Error(errors.map(r=>r.text).join(' '));
      const data=await readData(file,'model/gltf-binary');if(request!==modelRequest)return;
      const model=K.Content.validateModel({data,height:Number($('char-height').value)||220,scale:1,rotation:0,autoRig:true,autoMotion:true,motions:analysis?.model?.motions||{}});
      editorModel=model;editorClips=model.clips||[];previewSignature='';$('char-name').value=analysis?.name||cleanName(file.name);$('char-label').value=cleanName(file.name);$('model-file-label').textContent=file.name;$('char-rotation').value=analysis?.model?.rotation||0;
      buildMotionMapping(editorModel.motions);editorReport=analysis?.report||[{level:'ok',text:'GLB構造を確認しました。'},{level:'ok',text:editorClips.length+'個のモーションを検出。'}];renderReport(editorReport);syncSimpleCode();await refreshEditorPreview();
    }catch(e){if(request!==modelRequest)return;editorModel=null;editorClips=[];previewCharacter=null;previewFighter=null;modelFileError=e.message;$('model-file-label').textContent='GLBを読み込めませんでした';reportError('character-error',e);renderReport([{level:'error',text:e.message}]);}
    finally{if(request===modelRequest)modelLoading=false;}
  }
  async function saveCharacter(event){
    event.preventDefault();if($('save-character').disabled)return;$('character-error').hidden=true;const button=$('save-character'),session=editorSession,wasEditing=!!editorExistingId;button.disabled=true;
    try{
      if(modelLoading||previewLoading)throw new Error('GLBの解析とプレビューの読み込みが完了するまでお待ちください。');if(effectLoading)throw new Error('エフェクト画像を読み込んでいます。');if(modelFileError)throw new Error(modelFileError);if(effectFileError)throw new Error(effectFileError);if(previewLoadError)throw new Error(previewLoadError);if(editorRequiresModel&&!editorModel)throw new Error('導入するGLBモデルを選択してください。');
      const c=K.Content.validateCharacter(buildEditorCharacter());if(c.model)await K.Models.loadCharacter(c);if(session!==editorSession)return;
      await K.Content.saveCharacter(c);refreshContent();
      if(session===editorSession){selected[activeTarget]=c.id;$('character-dialog').close();refreshContent();resetGame();}showToast(c.name+'を'+(wasEditing?'更新':'追加')+'しました。');
    }catch(e){if(session===editorSession)reportError('character-error',e);}finally{if(session===editorSession)button.disabled=false;}
  }
  function openStageEditor(){stageRequest++;stageData='';stageLoading=false;stageSaving=false;$('stage-form').reset();$('stage-form').querySelector('[type="submit"]').disabled=false;$('stage-error').hidden=true;$('stage-image-preview').hidden=true;$('stage-file-label').textContent='背景のPNG画像を選択';$('stage-analysis').textContent='画像を画面全体に表示します。足元は画面の高さ80%の位置です。';openDialog('stage-dialog');}
  async function importStageImage(file){
    if(!file)return;const request=++stageRequest;stageData='';stageLoading=true;$('stage-error').hidden=true;$('stage-image-preview').hidden=true;$('stage-file-label').textContent='PNG画像を読み込み中…';
    try{
      if(file.type!=='image/png'&&!/\.png$/i.test(file.name))throw new Error('ステージはPNG画像を選択してください。');if(file.size>8*1024*1024)throw new Error('PNG画像は8MB以下にしてください。');
      const data=await readData(file,'image/png'),image=await loadImage(data);if(request!==stageRequest)return;
      const draft=K.Content.stageTemplate().stage;draft.id='stage-preview-check';draft.visual={theme:'image',image:data};K.Content.validateStage(draft);
      const a=K.Assist?.analyzeImage?await K.Assist.analyzeImage(image,'stage'):null;if(request!==stageRequest)return;
      stageData=data;$('stage-image-preview').src=data;$('stage-image-preview').hidden=false;$('stage-file-label').textContent=file.name;$('new-stage-name').value=cleanName(file.name);$('new-stage-label').value='カスタムステージ';$('stage-analysis').textContent=a?.report?.map(r=>r.text).join(' ')||image.width+' × '+image.height+'px。画面に合わせて背景を表示します。';
    }catch(e){if(request!==stageRequest)return;stageData='';$('stage-file-label').textContent='PNG画像を読み込めませんでした';reportError('stage-error',e);}finally{if(request===stageRequest)stageLoading=false;}
  }
  async function importEffectImage(file){
    if(!file)return;const request=++effectRequest,previousImage=editorEffectImage;effectLoading=true;effectFileError='';editorEffectImage='';effectLoadKey='';$('character-error').hidden=true;$('effect-file-status').textContent='エフェクト画像を読み込み中…';
    try{
      const mime=file.type==='image/png'||/\.png$/i.test(file.name)?'image/png':file.type==='image/webp'||/\.webp$/i.test(file.name)?'image/webp':null;if(!mime)throw new Error('エフェクト画像はPNGまたはWebPを選択してください。');if(file.size>8*1024*1024)throw new Error('エフェクト画像は8MB以下にしてください。');
      const data=await readData(file,mime),image=await loadImage(data);if(request!==effectRequest)return;const analysis=K.Assist?.analyzeImage?await K.Assist.analyzeImage(image,'effect'):null;if(request!==effectRequest)return;
      const columns=image.width%(analysis?.columns||1)===0?(analysis?.columns||1):1,rows=image.height%(analysis?.rows||1)===0?(analysis?.rows||1):1;const candidate=K.Content.characterTemplate().character;candidate.effects={special:{...getEffect(),image:data,columns,rows}};K.Content.validateCharacter(candidate);
      editorEffectImage=data;$('effect-columns').value=columns;$('effect-rows').value=rows;$('effect-file-status').textContent=file.name+' · '+image.width+'×'+image.height+'px。'+(analysis?.report?.map(r=>r.text).join(' ')||'コマ数を確認してください。');schedulePreview();
    }catch(e){if(request!==effectRequest)return;effectFileError=e.message;editorEffectImage=previousImage;$('effect-file-status').textContent='画像を読み込めませんでした。選び直すか画像を解除してください。';reportError('character-error',e);}finally{if(request===effectRequest)effectLoading=false;}
  }
  function renderLibrary(){const root=$('library-items');root.replaceChildren();for(const [type,items]of[['character',characters],['stage',stages]]){const title=document.createElement('h3');title.className='library-section-title';title.textContent=type==='character'?'FIGHTERS / キャラクター':'STAGES / ステージ';root.append(title);for(const item of items){const builtin=(type==='character'?K.Content.builtInCharacters:K.Content.builtInStages).some(i=>i.id===item.id);const row=document.createElement('div');row.className='library-item';const info=document.createElement('div'),name=document.createElement('strong'),description=document.createElement('small');name.textContent=item.name;description.textContent=(builtin?'初期データ':item.model?'GLBモデル':'追加データ')+' · '+(item.label||'');info.append(name,description);row.append(info);
      if(type==='character'){const edit=document.createElement('button');edit.className='text-button';edit.textContent='技・設定';edit.addEventListener('click',()=>openCharacterEditor(item));row.append(edit);}
      const exportButton=document.createElement('button');exportButton.className='text-button';exportButton.textContent='書出';exportButton.addEventListener('click',()=>download({format:'kagen',version:1,type,[type]:{...clone(item),id:builtin?'custom-'+item.id:item.id}},item.id+'.kagen.json'));row.append(exportButton);
      if(!builtin){const del=document.createElement('button');del.className='text-button delete-button';del.textContent='削除';del.addEventListener('click',async()=>{if(!confirm(item.name+'をこのブラウザから削除しますか？'))return;try{await K.Content.remove(type,item.id);refreshContent();resetGame();showToast('削除しました。');}catch(e){showToast(e.message,true);}});row.append(del);}root.append(row);}}
    const status=K.Content.storageStatus;$('storage-status').textContent=status.persistent?'保存先：このブラウザ。追加データは定期的に書き出してください。':'保存機能を利用できません：'+(status.error||status.warning||'ブラウザの保存設定を確認してください。');}
  function bind(){
    all('[data-mode]').forEach(b=>b.addEventListener('click',()=>setMode(b.dataset.mode)));
    all('[data-level]').forEach(b=>b.addEventListener('click',()=>{difficulty=b.dataset.level;resetGame();}));
    all('[data-target]').forEach(b=>b.addEventListener('click',()=>{activeTarget=Number(b.dataset.target);all('[data-target]').forEach(x=>{x.classList.toggle('active',x===b);x.setAttribute('aria-pressed',String(x===b));});renderRoster();}));
    $('player-select').addEventListener('change',e=>selectCharacter(e.target.value,0));$('opponent-select').addEventListener('change',e=>selectCharacter(e.target.value,1));$('stage-select').addEventListener('change',e=>{stageId=e.target.value;resetGame();});
    $('start-match').addEventListener('click',startMatch);$('rematch').addEventListener('click',()=>resetGame(true));$('back-to-setup').addEventListener('click',()=>resetGame());$('pause-restart').addEventListener('click',()=>resetGame(true));$('resume-match').addEventListener('click',()=>setPaused(false));$('pause-button').addEventListener('click',()=>setPaused(!paused));$('reset-position').addEventListener('click',()=>{engine.resetPositions();showToast('位置と体力をリセットしました。');});$('dummy-behavior').addEventListener('change',e=>{engine.setTrainingBehavior(e.target.value);preferences();});$('show-hitboxes').addEventListener('change',preferences);
    $('sound-toggle').addEventListener('click',()=>{sound=!sound;if(sound){enableAudio();playSound('round');}updateModeUI();});
    $('fullscreen').addEventListener('click',async()=>{try{if(document.fullscreenElement)await document.exitFullscreen();else if($('game-shell').requestFullscreen){const surface=window.matchMedia('(pointer: coarse), (max-width: 760px)').matches?document.documentElement:$('game-shell');await surface.requestFullscreen();}else showToast('このブラウザでは全画面表示を利用できません。');}catch(e){showToast('全画面表示を開始できませんでした。',true);}});
    $('open-library').addEventListener('click',()=>{renderLibrary();openDialog('library-dialog');});$('open-help').addEventListener('click',()=>openDialog('help-dialog'));$('controls-help').addEventListener('click',()=>openDialog('help-dialog'));
    $('add-character').addEventListener('click',()=>openCharacterEditor());$('library-add-char').addEventListener('click',()=>openCharacterEditor());$('edit-effects').addEventListener('click',()=>openCharacterEditor(characters.find(c=>c.id===selected[0])));
    $('add-stage').addEventListener('click',openStageEditor);$('library-add-stage').addEventListener('click',openStageEditor);
    all('.close-dialog').forEach(b=>b.addEventListener('click',()=>b.closest('dialog').close()));all('dialog').forEach(d=>d.addEventListener('close',onDialogClose));
    $('model-file').addEventListener('change',e=>onModelFile(e.target.files[0]));$('character-form').addEventListener('submit',saveCharacter);
    ['char-name','char-label','char-health','char-speed','char-power','char-height','char-rotation','auto-rig','auto-motion','effect-preset','effect-color','effect-columns','effect-rows','effect-fps','effect-scale'].forEach(id=>$(id).addEventListener('input',schedulePreview));
    $('preview-motion').addEventListener('change',()=>previewStart=performance.now()/1000);
    $('effect-target').addEventListener('change',changeEffectTarget);
    $('effect-file').addEventListener('change',e=>importEffectImage(e.target.files[0]));
    $('clear-effect-image').addEventListener('click',()=>{effectRequest++;effectLoading=false;effectFileError='';editorEffectImage='';$('effect-file').value='';$('effect-file-status').textContent='プリセットのエフェクトを使用します。';$('character-error').hidden=true;schedulePreview();});
    $('apply-simple-code').addEventListener('click',()=>{
      const map={name:'char-name',health:'char-health',speed:'char-speed',power:'char-power',height:'char-height',rotation:'char-rotation',effect:'effect-preset',effectColor:'effect-color'};
      const before=Object.fromEntries(Object.values(map).map(id=>[id,$(id).value])),oldEffects=clone(editorEffects),oldMoves=clone(editorCharacter.moves);
      try{
        const code=JSON.parse($('simple-code').value);if(!code||typeof code!=='object'||Array.isArray(code))throw new Error('設定はJSONオブジェクトで指定してください。');
        const moveKeys=['light','heavy','special','super'].flatMap(kind=>[kind+'Name',kind+'Damage']);
        for(const key of Object.keys(code))if(!map[key]&&!moveKeys.includes(key)&&!['jump','defense'].includes(key))throw new Error('未対応の項目「'+key+'」があります。');
        for(const [key,id]of Object.entries(map))if(code[key]!==undefined){
          if(['name','effect','effectColor'].includes(key)){if(typeof code[key]!=='string')throw new Error(key+'は文字列で指定してください。');}
          else if(typeof code[key]!=='number'||!Number.isFinite(code[key]))throw new Error(key+'は数値で指定してください。');
          if(key==='effect'&&!['energy','flame','electric','slash'].includes(code[key]))throw new Error('effectはenergy/flame/electric/slashから選んでください。');
          if(key==='effectColor'&&!/^#[0-9a-f]{6}$/i.test(code[key]))throw new Error('effectColorは#と6桁の16進数で指定してください。');
          $(id).value=String(code[key]);
        }
        const candidate=buildEditorCharacter();candidate.moves=clone(oldMoves);for(const key of ['jump','defense'])if(code[key]!==undefined){if(typeof code[key]!=='number'||!Number.isFinite(code[key]))throw new Error(key+'は数値で指定してください。');candidate.stats[key]=code[key];}
        for(const kind of ['light','heavy','special','super']){
          if(code[kind+'Name']!==undefined){if(typeof code[kind+'Name']!=='string')throw new Error(kind+'Nameは文字列で指定してください。');candidate.moves[kind].name=code[kind+'Name'];}
          if(code[kind+'Damage']!==undefined){if(typeof code[kind+'Damage']!=='number')throw new Error(kind+'Damageは数値で指定してください。');candidate.moves[kind].damage=code[kind+'Damage'];}
        }
        const checked=K.Content.validateCharacter(candidate);editorCharacter.moves=clone(checked.moves);editorCharacter.stats=clone(checked.stats);editorEffects=clone(checked.effects||{});syncSimpleCode();refreshEditorPreview();$('character-error').hidden=true;showToast('技と設定を反映しました。プレビューで確認してください。');
      }catch(e){for(const [id,value]of Object.entries(before))$(id).value=value;editorEffects=oldEffects;editorCharacter.moves=oldMoves;reportError('character-error',e);}
    });
    $('stage-file').addEventListener('change',e=>importStageImage(e.target.files[0]));
    $('stage-form').addEventListener('submit',async e=>{
      e.preventDefault();if(stageSaving)return;$('stage-error').hidden=true;const request=stageRequest,button=$('stage-form').querySelector('[type="submit"]');stageSaving=true;button.disabled=true;
      try{if(stageLoading)throw new Error('PNG画像の読み込み完了までお待ちください。');if(!stageData)throw new Error('PNG画像を選択してください。');const stage=K.Content.stageTemplate().stage;stage.id=newId('stage');stage.name=$('new-stage-name').value.trim();stage.label=$('new-stage-label').value.trim()||'カスタムステージ';stage.visual={theme:'image',image:stageData};await K.Content.saveStage(stage);refreshContent();if(request===stageRequest){stageId=stage.id;$('stage-dialog').close();refreshContent();resetGame();}showToast(stage.name+'を追加しました。');}catch(err){if(request===stageRequest)reportError('stage-error',err);}finally{if(request===stageRequest){stageSaving=false;button.disabled=false;}}
    });
    $('export-backup').addEventListener('click',()=>download(K.Content.exportBackup(),'KAGEN-backup-'+new Date().toISOString().slice(0,10)+'.json'));
    $('import-package').addEventListener('change',async e=>{const file=e.target.files[0];if(!file)return;try{const result=await K.Content.importFile(file);refreshContent();resetGame();showToast('キャラクター'+result.characters+'体・ステージ'+result.stages+'件を読み込みました。');}catch(err){showToast(err.message,true);}finally{e.target.value='';}});
    document.addEventListener('keydown',e=>{if(document.querySelector('dialog[open]')||/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName||''))return;if(e.code==='Enter'&&!e.repeat){e.preventDefault();if(engine.phase==='idle')startMatch();else if(engine.phase==='matchover')resetGame(true);return;}if(e.code==='Escape'&&!e.repeat){setPaused(!paused);return;}if(e.code==='KeyR'&&mode==='training'&&!e.repeat){engine.resetPositions();return;}if(keyMaps[0][e.code]||keyMaps[1][e.code]){e.preventDefault();keys.add(e.code);}});
    document.addEventListener('keyup',e=>keys.delete(e.code));window.addEventListener('blur',()=>{keys.clear();touch.clear();setPaused(true);});document.addEventListener('visibilitychange',()=>{if(document.hidden)setPaused(true);});
    const pointerSets=new Map();all('[data-touch]').forEach(b=>{const active=new Set();pointerSets.set(b,active);b.addEventListener('pointerdown',e=>{e.preventDefault();b.setPointerCapture(e.pointerId);active.add(e.pointerId);touch.add(b.dataset.touch);b.classList.add('pressed');if(sound)enableAudio();});const release=e=>{active.delete(e.pointerId);if(!active.size){touch.delete(b.dataset.touch);b.classList.remove('pressed');}};b.addEventListener('pointerup',release);b.addEventListener('pointercancel',release);b.addEventListener('lostpointercapture',release);b.addEventListener('contextmenu',e=>e.preventDefault());});
    window.addEventListener('gamepadconnected',()=>{document.body.classList.add('gamepad-active');showToast('ゲームパッドを接続しました。');});window.addEventListener('gamepaddisconnected',()=>document.body.classList.remove('gamepad-active'));
  }
  async function init(){try{await K.Content.init();restorePreferences();renderer=new K.Renderer($('arena'));bind();refreshContent();resetGame();requestAnimationFrame(loop);if(!K.Content.storageStatus.persistent)showToast('追加データを保存できません。ブラウザの保存設定を確認してください。',true);}catch(e){showToast('起動時にエラーが発生しました：'+e.message,true);console.error(e);}}
  init();
})();
