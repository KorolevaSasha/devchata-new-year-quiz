import { questions, polls, ranks } from './content.mjs';
export const teams=['Мамы','Дочки'];
export function createGame(){return {phase:'lobby',i:0,open:false,players:[],marks:{},votes:{},counted:[]}}
export function join(g,id,name,team){
  if(g.players.some(p=>p.id===id)) return;
  if(![0,1].includes(team)||typeof name!=='string'||!name.trim()||name.trim().length>32) throw Error('Введите имя и выберите команду.');
  if(g.players.filter(p=>p.team===team).length>=[3,5][team]) throw Error('В этой команде уже все места заняты.');
  g.players.push({id,name:name.trim(),team});
}
export function vote(g,id,i,value){
  if(g.phase!=='poll'||i!==g.i||g.open||!g.players.some(p=>p.id===id)||!['Стрём','Норм'].includes(value)) return false;
  (g.votes[i]??={})[id]=value;
  return true;
}
export function advance(g,act){
  const phase=p=>{g.phase=p;g.i=0;g.open=false};
  if(g.phase==='lobby'&&act==='start'&&g.players.length===8) phase('quiz');
  else if(g.phase==='quiz'||g.phase==='poll'){
    const quiz=g.phase==='quiz';
    if(act==='reveal'){g.open=true;return}
    if(act==='end'){if(!quiz&&g.open&&!g.counted.includes(g.i))g.counted.push(g.i);phase(quiz?'scores':'summary');return}
    if(act==='skip'||(g.open&&(quiz?['zero','one'].includes(act):act==='next'))){
      if(act!=='skip'){
        if(quiz) g.marks[g.i]=Number(act==='one');
        else g.counted.push(g.i);
      }
      g.open=false;
      if(++g.i===(quiz?questions:polls).length) phase(quiz?'scores':'summary');
    }
  } else if(g.phase==='scores'&&act==='start') phase('poll');
  else if(g.phase==='summary'&&act==='next') phase('final');
}
export function scores(g){return teams.map((name,t)=>{
  const marks=Object.entries(g.marks).filter(([i])=>questions[i].team===t);
  const hits=marks.reduce((s,[,v])=>s+v,0), n=marks.length, pct=n?Math.round(100*hits/n):null;
  return {name,hits,n,pct,rank:n?ranks[t][pct===100?4:pct>75?3:pct>50?2:pct>25?1:0]:'Нет оценённых ответов'};
})}
function ballots(g,i){return g.players.map(({id,name,team})=>({name,team,value:g.votes[i]?.[id]??null}))}
export function summary(g){
  let agree=0,total=0,minGap=Infinity,split=[],unanimous=[];
  for(const i of g.counted){
    const rows=ballots(g,i).filter(r=>r.value), a=rows.filter(r=>r.team===0), b=rows.filter(r=>r.team===1);
    for(const x of a)for(const y of b){total++;if(x.value===y.value)agree++}
    if(rows.length===8&&rows.every(r=>r.value===rows[0].value))unanimous.push(i);
    if(rows.length<2)continue;
    const yes=rows.filter(r=>r.value==='Норм').length;
    if(!yes||yes===rows.length)continue;
    const gap=Math.abs(2*yes-rows.length)/rows.length;
    if(gap<minGap){minGap=gap;split=[]}
    if(gap===minGap)split.push(i);
  }
  return {pct:total?Math.round(100*agree/total):null,split,unanimous};
}
export function view(g,id){
  const me=g.players.find(p=>p.id===id);
  const state={phase:g.phase,i:g.i,open:g.open,players:g.players.map(({name,team})=>({name,team})),me:me?{name:me.name,team:me.team}:null};
  if(g.phase==='poll'){
    state.count=Object.keys(g.votes[g.i]??{}).length;
    state.mine=g.votes[g.i]?.[id]??null;
    if(g.open)state.ballots=ballots(g,g.i);
  }
  if(g.phase==='scores')state.scores=scores(g);
  if(g.phase==='summary')state.summary=summary(g);
  return state;
}
