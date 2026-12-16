const $ = (selector) => document.querySelector(selector);
const page = document.body.dataset.page;
const dateFormat = new Intl.DateTimeFormat('en-AU', { day:'numeric', month:'long', year:'numeric', timeZone:'Australia/Sydney' });
const shortDate = new Intl.DateTimeFormat('en-AU', { day:'numeric', month:'short', year:'numeric', timeZone:'Australia/Sydney' });
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function decodeEntities(value){
  let text=String(value??'');
  const named={apos:"'",quot:'"',amp:'&',lt:'<',gt:'>'};
  for(let i=0;i<2;i++)text=text.replace(/&(?:#(x[0-9a-f]{1,6}|\d+)|([a-z]+));/gi,(match,code,entity)=>{
    if(code){const point=code[0].toLowerCase()==='x'?parseInt(code.slice(1),16):parseInt(code,10);return point>0&&point<=0x10ffff?String.fromCodePoint(point):match;}
    return named[(entity||'').toLowerCase()]??match;
  });
  return text;
}
function normalizeKey(value){return decodeEntities(value).normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'');}
const artistNameIndex=new Map();
function artistKey(value){const key=normalizeKey(value);if(key==='theveronica')return 'theveronicas';if(key==='dma')return 'dmas';return key;}
function nameQuality(value){
  const words=String(value||'').trim().split(/\s+/).filter(Boolean);
  const titleCase=words.filter(word=>word[0]===word[0].toUpperCase()&&word.slice(1)===word.slice(1).toLowerCase()).length;
  const lower=String(value||'')===String(value||'').toLowerCase();
  const upper=String(value||'').length>3&&String(value||'')===String(value||'').toUpperCase();
  return titleCase-(lower?2:0)-(upper?3:0);
}
function canonicalArtistName(value){
  const key=artistKey(value);
  if(key==='theveronicas')return "The Veronica's";
  if(key==='dmas')return "DMA's";
  return artistNameIndex.get(key)||decodeEntities(value).trim();
}
function buildArtistNameIndex(rows){
  artistNameIndex.clear();
  for(const row of rows)for(const value of [row.artist,row.original]){
    const decoded=decodeEntities(value).trim(), key=artistKey(decoded);
    if(!key||key==='theveronicas'||key==='dmas')continue;
    const prior=artistNameIndex.get(key);
    if(!prior||nameQuality(decoded)>nameQuality(prior))artistNameIndex.set(key,decoded);
  }
}
function rowKey(row){return [row.artist,row.song,row.original,String(year(row))].map(normalizeKey).join('|');}
function rowQuality(row){
  const names=[row.artist,row.song,row.original].map(value=>String(value||'').trim());
  const titleCase=names.reduce((score,value)=>score+value.split(/\s+/).filter(word=>word&&word[0]===word[0].toUpperCase()&&word.slice(1)===word.slice(1).toLowerCase()).length,0);
  const allCaps=names.some(value=>value.length>3&&value===value.toUpperCase());
  return titleCase-(allCaps?5:0)+(row.youtubeId?5:0)+(exactDate(row)?2:0)+(String(row.song).includes(' ')?1:0);
}
function dedupeRows(rows){
  const unique=new Map();
  for(const input of rows){
    const row={...input};
    for(const field of ['song','artist','original','title'])row[field]=decodeEntities(row[field]);
    row.artist=canonicalArtistName(row.artist);
    row.original=canonicalArtistName(row.original);
    if(/^\s*behind\b/i.test(row.title||''))continue;
    const key=rowKey(row), prior=unique.get(key);
    if(!prior){unique.set(key,row);continue;}
    const preferred=rowQuality(row)>rowQuality(prior)?row:prior;
    const secondary=preferred===row?prior:row;
    unique.set(key,{...secondary,...preferred,
      youtubeId:preferred.youtubeId||secondary.youtubeId,
      date:exactDate(preferred)?preferred.date:(exactDate(secondary)?secondary.date:preferred.date||secondary.date),
      datePrecision:exactDate(preferred)||exactDate(secondary)?undefined:(preferred.datePrecision||secondary.datePrecision),
      title:preferred.title||secondary.title
    });
  }
  return [...unique.values()].sort(compareNewest);
}
const year = row => Number(row.coveredYear || String(row.date || '').slice(0,4));
const exactDate = row => row.datePrecision !== 'year' && /^\d{4}-\d{2}-\d{2}$/.test(row.date || '');
let covers = [];
let hottestIndex = new Map();
let hottestRows = [];
let airplayData = null;

function normalizeSong(value){
  return normalizeKey(String(value||'').replace(/\s*[\[({]\s*(?:triple\s+j\s+)?like\s+a\s+version[^)\]}]*[\])}]\s*$/i,''));
}
function buildHottestIndex(rows){
  hottestIndex=new Map();
  hottestRows=rows;
  for(const entry of rows){
    if(!['annual','like-a-version'].includes(entry.kind))continue;
    const key=`${artistKey(entry.artist)}|${normalizeSong(entry.song)}`;
    if(!hottestIndex.has(key))hottestIndex.set(key,[]);
    hottestIndex.get(key).push(entry);
  }
  for(const entries of hottestIndex.values())entries.sort((a,b)=>a.year-b.year||a.rank-b.rank);
}
function hottestBadges(row){
  const entries=hottestIndex.get(`${artistKey(row.artist)}|${normalizeSong(row.song)}`)||[];
  return entries.length?`<span class="chart-badges">${entries.map(entry=>{
    const isLav=entry.kind==='like-a-version';
    const label=isLav?`Hottest 100 Like A Version 2023, number ${entry.rank}`:`Hottest 100 ${entry.year}, number ${entry.rank}`;
    const mark=isLav?'<span class="chart-mark chart-mark-lav"><span>LAV</span><b>100</b></span>':'<span class="chart-mark chart-mark-annual"><span>H</span><b>100</b></span>';
    return `<a class="chart-badge ${isLav?'lav-chart':'annual-chart'}" href="${esc(entry.url)}" target="_blank" rel="noreferrer" data-tooltip="${esc(label)}" aria-label="${esc(label)}">${mark}</a>`;
  }).join('')}</span>`:'';
}

function initChartTooltips(){
  let activeBadge=null, tooltip=null;
  function hide(){
    if(activeBadge?.getAttribute('aria-describedby')==='chart-badge-tooltip')activeBadge.removeAttribute('aria-describedby');
    tooltip?.remove();
    activeBadge=null;
    tooltip=null;
  }
  function position(){
    if(!activeBadge?.isConnected||!tooltip){hide();return;}
    const anchor=activeBadge.getBoundingClientRect();
    if(anchor.bottom<0||anchor.top>window.innerHeight){hide();return;}
    const tip=tooltip.getBoundingClientRect();
    const pad=8;
    const left=Math.max(pad,Math.min(window.innerWidth-tip.width-pad,anchor.left+anchor.width/2-tip.width/2));
    const above=anchor.top>=tip.height+14;
    const top=above?anchor.top-tip.height-10:Math.min(window.innerHeight-tip.height-pad,anchor.bottom+10);
    tooltip.classList.toggle('below',!above);
    tooltip.style.left=`${left}px`;
    tooltip.style.top=`${top}px`;
    tooltip.style.setProperty('--arrow-left',`${Math.max(9,Math.min(tip.width-9,anchor.left+anchor.width/2-left))}px`);
  }
  function show(badge){
    const label=badge?.dataset.tooltip;
    if(!label)return;
    hide();
    activeBadge=badge;
    tooltip=document.createElement('span');
    tooltip.className='chart-tooltip';
    tooltip.id='chart-badge-tooltip';
    tooltip.setAttribute('role','tooltip');
    tooltip.textContent=label;
    document.body.append(tooltip);
    badge.setAttribute('aria-describedby',tooltip.id);
    position();
  }
  document.addEventListener('pointerover',event=>{
    const badge=event.target.closest?.('.chart-badge');
    if(badge&&badge!==activeBadge)show(badge);
  });
  document.addEventListener('pointerout',event=>{
    const badge=event.target.closest?.('.chart-badge');
    if(badge&&!badge.contains(event.relatedTarget))hide();
  });
  document.addEventListener('focusin',event=>{
    const badge=event.target.closest?.('.chart-badge');
    if(badge)show(badge);
  });
  document.addEventListener('focusout',event=>{
    if(event.target.closest?.('.chart-badge'))hide();
  });
  document.addEventListener('scroll',position,true);
  window.addEventListener('resize',position);
}

function dateValue(row) { return row?.date ? new Date(`${row.date}T12:00:00Z`) : null; }
function displayDate(row, {short=false}={}) {
  if (!row) return '—';
  if (!exactDate(row)) return String(year(row));
  return (short ? shortDate : dateFormat).format(dateValue(row));
}
function compareNewest(a,b) { return String(b.date || '').localeCompare(String(a.date || '')); }
function latest(rows) { return [...rows].sort(compareNewest)[0] || null; }

function elapsed(date) {
  if (!date) return null;
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).map(part=>[part.type,part.value]));
  const [sy,sm,sd] = date.split('-').map(Number), ty=Number(parts.year), tm=Number(parts.month), td=Number(parts.day);
  let months=(ty-sy)*12+(tm-sm);
  if (td<sd) months--;
  months=Math.max(0,months);
  const years=Math.floor(months/12), remainingMonths=months%12;
  if (years || remainingMonths) return { months, label:[years&&`${years}y`,remainingMonths&&`${remainingMonths}mo`].filter(Boolean).join(' ')+' ago' };
  const days=Math.max(0,Math.floor((Date.UTC(ty,tm-1,td)-Date.UTC(sy,sm-1,sd))/86400000));
  return { months:0, label:days===0?'today':`${days}d ago` };
}
function pitchStatus(row) {
  if (!row) return {label:'No sessions recorded', className:'neutral'};
  if (!exactDate(row)) return {label:'Date needed', className:'neutral'};
  const age=elapsed(row.date);
  if (age.months>=18) return {label:'Ready to pitch',className:'ready'};
  if (age.months>=11) return {label:'It’s worth a try',className:'try'};
  return {label:'Recently in studio',className:'recent'};
}
function artistMap() {
  const map=new Map();
  for(const row of covers){
    const key=artistKey(row.artist);
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(row);
  }
  return [...map].map(([,sessions])=>({name:canonicalArtistName(sessions[0].artist),sessions:[...sessions].sort(compareNewest),originals:new Set(sessions.map(row=>artistKey(row.original))).size}));
}
function artistsByOriginal() {
  const map=new Map();
  for(const row of covers){
    const key=artistKey(row.original);
    if(!map.has(key))map.set(key,[]);
    map.get(key).push(row);
  }
  return new Map([...map.values()].map(rows=>[canonicalArtistName(rows[0].original),rows]));
}
function profileName(name){const canonical=canonicalArtistName(name);return `<a class="artist-name-link" href="artist-lookup.html?artist=${encodeURIComponent(canonical)}">${esc(canonical)}</a>`;}
function artistLink(name,label='VIEW PROFILE') { return `<a class="mini-link" href="artist-lookup.html?artist=${encodeURIComponent(canonicalArtistName(name))}">${label}</a>`; }
function pitchBadge(status) { return `<span class="pitch-badge ${status.className}">${esc(status.label)}</span>`; }

function initCovers(){
  const search=$('#coverSearch'), filter=$('#yearFilter'), sort=$('#coverSort'), rows=$('#coverRows');
  if(!search||!rows)return;
  filter.innerHTML='<option value="all">All years</option>'+[...new Set(covers.map(year))].sort((a,b)=>b-a).map(value=>`<option value="${value}">${value}</option>`).join('');
  let shown=12;
  function render(){
    const q=search.value.trim().toLowerCase(), selected=filter.value;
    let list=covers.filter(row=>`${row.song} ${row.artist} ${row.original}`.toLowerCase().includes(q)&&(selected==='all'||String(year(row))===selected));
    if(sort.value==='newest')list.sort(compareNewest);
    if(sort.value==='oldest')list.sort((a,b)=>String(a.date||'').localeCompare(String(b.date||'')));
    if(sort.value==='song')list.sort((a,b)=>a.song.localeCompare(b.song));
    if(sort.value==='artist')list.sort((a,b)=>a.artist.localeCompare(b.artist));
    $('#coverCount').textContent=`${list.length} ${list.length===1?'cover':'covers'} found`;
    rows.innerHTML=list.slice(0,shown).map(row=>`<tr><td><span>${esc(row.song)}</span>${hottestBadges(row)}</td><td>${profileName(row.artist)}</td><td>${profileName(row.original)}</td><td>${year(row)}</td><td><button class="watch-btn" data-id="${esc(row.youtubeId)}" data-song="${esc(row.song)}" data-artist="${esc(row.artist)}" data-original="${esc(row.original)}" data-year="${year(row)}" aria-label="Watch ${esc(row.song)}">▶</button></td></tr>`).join('');
    $('#coverEmpty').hidden=list.length>0;
    $('#loadMoreCovers').hidden=shown>=list.length;
  }
  [search,filter,sort].forEach(control=>control.addEventListener('input',()=>{shown=12;render();}));
  $('#clearCoverFilters').onclick=()=>{search.value='';filter.value='all';sort.value='newest';shown=12;render();};
  $('#loadMoreCovers').onclick=()=>{shown+=12;render();};
  rows.addEventListener('click',event=>{const button=event.target.closest('.watch-btn');if(button)openVideo(button);});
  const searchParam=new URLSearchParams(location.search).get('q');
  if(searchParam)search.value=searchParam;
  render();
  $('#totalCount').textContent=covers.length.toLocaleString();
  $('#yearsCount').textContent=`${Math.min(...covers.map(year))}–${Math.max(...covers.map(year))}`;
}

function initArtists(){
  const search=$('#artistDirectorySearch'), rows=$('#artistRows');
  if(!search||!rows)return;
  function render(){
    const q=search.value.trim().toLowerCase();
    const artists=artistMap().filter(item=>item.name.toLowerCase().includes(q)).sort((a,b)=>b.sessions.length-a.sessions.length||a.name.localeCompare(b.name));
    $('#artistDirectoryCount').textContent=`${artists.length} ${artists.length===1?'artist':'artists'} found`;
    rows.innerHTML=artists.map(item=>{
      const last=item.sessions[0], status=pitchStatus(last);
      return `<tr><td>${profileName(item.name)}</td><td>${item.sessions.length}</td><td>${item.originals}</td><td>${displayDate(last,{short:true})}</td><td>${pitchBadge(status)}</td><td>${artistLink(item.name,'VIEW PROFILE')}</td></tr>`;
    }).join('');
    $('#artistEmpty').hidden=artists.length>0;
  }
  search.addEventListener('input',render);render();
}

function initSongFinder(){
  if(page!=='song-finder')return;
  const search=$('#songFinderSearch'), sort=$('#songFinderSort'), rows=$('#songFinderRows');
  if(!search||!sort||!rows)return;
  const annualRows=hottestRows.filter(entry=>entry.kind==='annual'&&/^\d{4}$/.test(String(entry.countdown??entry.year)));
  if(!annualRows.length){
    $('#songFinderCount').textContent='The annual Hottest 100 index is not available yet. Run the archive update to load it.';
    $('#songFinderEmpty').textContent='Annual chart data has not been loaded yet.';
    $('#songFinderEmpty').hidden=false;
    $('#loadMoreSongs').hidden=true;
    return;
  }

  const coveredSongs=new Set(covers.map(row=>`${artistKey(row.original)}|${normalizeSong(row.song)}`));
  const artistYearCounts=new Map();
  for(const entry of annualRows){
    const key=`${artistKey(entry.artist)}|${Number(entry.year)}`;
    artistYearCounts.set(key,(artistYearCounts.get(key)||0)+1);
  }
  const originalHistory=new Map();
  for(const row of covers){
    const key=artistKey(row.original), record=originalHistory.get(key)||{count:0,last:null};
    record.count++;
    if(!record.last||String(row.date||'').localeCompare(String(record.last.date||''))>0)record.last=row;
    originalHistory.set(key,record);
  }

  const candidates=new Map();
  for(const entry of annualRows){
    const key=`${artistKey(entry.artist)}|${normalizeSong(entry.song)}`;
    if(coveredSongs.has(key))continue;
    if(!candidates.has(key))candidates.set(key,{artist:canonicalArtistName(entry.artist),song:decodeEntities(entry.song),appearances:[]});
    candidates.get(key).appearances.push(entry);
  }
  const currentYear=Number(new Intl.DateTimeFormat('en-AU',{timeZone:'Australia/Sydney',year:'numeric'}).format(new Date()));
  const ranked=[...candidates.values()].map(candidate=>{
    const history=originalHistory.get(artistKey(candidate.artist))||{count:0,last:null};
    const historyMonths=history.last?(exactDate(history.last)?elapsed(history.last.date).months:Math.max(0,(currentYear-year(history.last))*12)):0;
    const staleFactor=Math.min(1,Math.max(0,(historyMonths-12)/36));
    const historyBoost=1+Math.min(.3,Math.log2(1+history.count)*.08*staleFactor);
    let rawScore=0;
    for(const entry of candidate.appearances){
      const chartYear=Number(entry.year||entry.countdown), rank=Math.max(1,Math.min(100,Number(entry.rank)||100));
      const repeatCount=artistYearCounts.get(`${artistKey(entry.artist)}|${chartYear}`)||1;
      const positionWeight=.5+.5*((101-rank)/100);
      const recencyWeight=Math.pow(.78,Math.max(0,currentYear-chartYear));
      const repeatBoost=1+Math.min(.36,Math.max(0,repeatCount-1)*.12);
      rawScore+=positionWeight*recencyWeight*repeatBoost*historyBoost;
    }
    const latest=[...candidate.appearances].sort((a,b)=>Number(b.year)-Number(a.year)||Number(a.rank)-Number(b.rank))[0];
    return {...candidate,history,latest,rawScore,years:[...new Set(candidate.appearances.map(entry=>Number(entry.year)))].sort((a,b)=>a-b),latestArtistCount:artistYearCounts.get(`${artistKey(candidate.artist)}|${Number(latest.year)}`)||1};
  });
  const maxScore=Math.max(1,...ranked.map(item=>item.rawScore));
  ranked.forEach(item=>item.score=Math.round(item.rawScore/maxScore*100));
  const years=[...new Set(annualRows.map(entry=>Number(entry.year)))].sort((a,b)=>a-b);
  $('#songFinderYears').textContent=years.length?`${years[0]}–${years[years.length-1]} · ${years.length} annual countdowns`:'';
  let shown=50;
  function render(){
    const query=search.value.trim().toLowerCase();
    let list=ranked.filter(item=>`${item.song} ${item.artist} ${item.years.join(' ')}`.toLowerCase().includes(query));
    if(sort.value==='recent')list.sort((a,b)=>Number(b.latest.year)-Number(a.latest.year)||Number(a.latest.rank)-Number(b.latest.rank));
    else if(sort.value==='artist')list.sort((a,b)=>a.artist.localeCompare(b.artist)||a.song.localeCompare(b.song));
    else if(sort.value==='song')list.sort((a,b)=>a.song.localeCompare(b.song)||a.artist.localeCompare(b.artist));
    else list.sort((a,b)=>b.rawScore-a.rawScore||Number(b.latest.year)-Number(a.latest.year));
    $('#songFinderCount').textContent=`${list.length.toLocaleString()} uncovered ${list.length===1?'song':'songs'} found`;
    rows.innerHTML=list.slice(0,shown).map(item=>{
      const recent=item.history.last?`last ${displayDate(item.history.last,{short:true})}`:'no covers in archive';
      const history=item.history.count?`${item.history.count} ${item.history.count===1?'cover':'covers'} · ${recent}`:'No covers in archive';
      const repeat=item.latestArtistCount>1?`<small>${item.latestArtistCount} songs by artist in ${item.latest.year}</small>`:'';
      return `<tr><td class="finder-song">${esc(item.song)}</td><td>${profileName(item.artist)}</td><td><strong>${item.latest.year} · #${item.latest.rank}</strong>${repeat}</td><td>${item.years.join(', ')}</td><td>${esc(history)}</td><td><span class="finder-score">${item.score}</span></td></tr>`;
    }).join('');
    $('#songFinderEmpty').hidden=list.length>0;
    $('#loadMoreSongs').hidden=shown>=list.length;
  }
  search.addEventListener('input',()=>{shown=50;render();});
  sort.addEventListener('change',()=>{shown=50;render();});
  $('#loadMoreSongs').addEventListener('click',()=>{shown+=50;render();});
  render();
}

function creditKeys(value){
  return [...new Set(String(value||'').replace(/\b(?:feat(?:uring)?|ft)\.?\s+/gi,' & ').split(/\s*(?:&|,|\s+x\s+)\s*/i).map(name=>artistKey(name.trim())).filter(Boolean))];
}
function mondayOf(value){
  const date=new Date(`${value}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7));
  return date;
}
function weekGap(later,earlier){return Math.max(0,Math.round((later-earlier)/604800000));}
function initAirplayWatchlist(){
  if(page!=='airplay')return;
  const search=$('#airplaySearch'), sort=$('#airplaySort'), rows=$('#airplayRows');
  if(!search||!sort||!rows)return;
  if(!airplayData?.tracks?.length){
    $('#airplayCount').textContent='The RadioMonitor snapshot is not available.';
    $('#airplayEmpty').textContent='Add data/airplay.json to the site files.';
    $('#airplayEmpty').hidden=false;
    $('#loadMoreAirplay').hidden=true;
    return;
  }
  const targetYear=Number(String(airplayData.eligibilityEnd).slice(0,4));
  const priorYears=new Set([targetYear-3,targetYear-2,targetYear-1]);
  const artistHistory=new Map();
  for(const entry of hottestRows){
    const chartYear=Number(entry.year||entry.countdown);
    if(entry.kind!=='annual'||!priorYears.has(chartYear))continue;
    for(const key of creditKeys(entry.artist)){
      if(!artistHistory.has(key))artistHistory.set(key,[]);
      artistHistory.get(key).push({year:chartYear,rank:Number(entry.rank),artist:entry.artist});
    }
  }
  const endWeek=mondayOf(airplayData.periodEnd);
  const candidates=airplayData.tracks.map(track=>{
    const supports=new Map();
    for(const credit of creditKeys(track.artist))for(const hit of artistHistory.get(credit)||[]){
      const key=`${hit.year}|${hit.rank}|${credit}`;
      if(!supports.has(key))supports.set(key,hit);
    }
    const h100Hits=[...supports.values()].sort((a,b)=>b.year-a.year||a.rank-b.rank);
    const h100Weight=h100Hits.reduce((sum,hit)=>sum+((101-hit.rank)/100)*Math.pow(.65,Math.max(0,targetYear-1-hit.year)),0);
    const h100Boost=Math.min(.15,h100Weight*.08);
    const weeks=track.weeks||[];
    let weightedPlays=0,recent4=0,previous4=0;
    for(const week of weeks){
      const age=weekGap(endWeek,mondayOf(week.weekStart));
      weightedPlays+=Number(week.plays||0)*Math.pow(.97,age);
      if(age<4)recent4+=Number(week.plays||0);
      else if(age<8)previous4+=Number(week.plays||0);
    }
    const consistency=1+Math.min(.2,Math.max(0,weeks.length-1)*.01);
    const airplayScore=weightedPlays*consistency;
    return {...track,h100Hits,h100Boost,airplayScore,rawScore:airplayScore*(1+h100Boost),recent4,previous4,
      momentum:previous4?((recent4-previous4)/previous4)*100:null};
  });
  const maxScore=Math.max(1,...candidates.map(item=>item.rawScore));
  candidates.forEach(item=>item.score=Math.round(item.rawScore/maxScore*100));
  $('#airplayTrackCount').textContent=Number(airplayData.eligibleTrackCount||candidates.length).toLocaleString();
  $('#airplayPlayCount').textContent=Number(airplayData.eligiblePlayRecords||0).toLocaleString();
  $('#airplayPeriod').textContent=`${shortDate.format(new Date(`${airplayData.periodStart}T12:00:00Z`))}–${shortDate.format(new Date(`${airplayData.periodEnd}T12:00:00Z`))}`;
  $('#airplayWindow').textContent=`Eligible releases: ${airplayData.eligibilityStart}–${airplayData.eligibilityEnd}`;
  let shown=50;
  function render(){
    const query=search.value.trim().toLowerCase();
    let list=candidates.filter(item=>`${item.artist} ${item.title} ${item.isrc||''}`.toLowerCase().includes(query));
    if(sort.value==='plays')list.sort((a,b)=>b.plays-a.plays||b.rawScore-a.rawScore);
    else if(sort.value==='momentum')list.sort((a,b)=>(b.momentum??-Infinity)-(a.momentum??-Infinity)||b.rawScore-a.rawScore);
    else if(sort.value==='artist')list.sort((a,b)=>a.artist.localeCompare(b.artist)||a.title.localeCompare(b.title));
    else if(sort.value==='song')list.sort((a,b)=>a.title.localeCompare(b.title)||a.artist.localeCompare(b.artist));
    else list.sort((a,b)=>b.rawScore-a.rawScore);
    $('#airplayCount').textContent=`${list.length.toLocaleString()} eligible ${list.length===1?'song':'songs'} found`;
    rows.innerHTML=list.slice(0,shown).map(item=>{
      const support=item.h100Hits.length?item.h100Hits.slice(0,3).map(hit=>`<span class="airplay-h100-chip" title="${esc(hit.artist)} · Hottest 100 ${hit.year} · #${hit.rank}">${hit.year} #${hit.rank}</span>`).join(''):'<span class="airplay-no-hit">No top 100 entry</span>';
      const momentum=item.momentum===null?'—':`${item.momentum>0?'+':''}${Math.round(item.momentum)}%`;
      return `<tr><td class="airplay-song">${esc(item.title)}<small>${item.releaseDate}</small></td><td>${profileName(item.artist)}</td><td>${Number(item.plays).toLocaleString()}<small class="momentum-value">${momentum} recent momentum</small></td><td>${item.weeks.length}</td><td>${displayDate({date:item.lastPlayed},{short:true})}</td><td><div class="airplay-h100-list">${support}</div></td><td>${Number(item.impressions||0).toLocaleString()}</td><td><span class="airplay-score">${item.score}</span></td></tr>`;
    }).join('');
    $('#airplayEmpty').hidden=list.length>0;
    $('#loadMoreAirplay').hidden=shown>=list.length;
  }
  search.addEventListener('input',()=>{shown=50;render();});
  sort.addEventListener('change',()=>{shown=50;render();});
  $('#loadMoreAirplay').addEventListener('click',()=>{shown+=50;render();});
  render();
}

function sessionTable(rows){
  if(!rows.length)return '<p class="empty-note">No Like A Version sessions listed.</p>';
  return `<div class="table-wrap profile-table"><table><thead><tr><th>SONG NAME</th><th>ORIGINALLY RECORDED BY</th><th>DATE</th><th>YEAR</th><th></th></tr></thead><tbody>${rows.map(row=>`<tr><td><span>${esc(row.song)}</span>${hottestBadges(row)}</td><td>${profileName(row.original)}</td><td>${displayDate(row,{short:true})}</td><td>${year(row)}</td><td><button class="watch-btn" data-id="${esc(row.youtubeId)}" data-song="${esc(row.song)}" data-artist="${esc(row.artist)}" data-original="${esc(row.original)}" data-year="${year(row)}" aria-label="Watch ${esc(row.song)}">▶</button></td></tr>`).join('')}</tbody></table></div>`;
}
function coveredSongsTable(rows){
  if(!rows.length)return '<p class="empty-note">No Like A Version covers of this artist’s songs listed.</p>';
  return `<div class="table-wrap profile-table"><table><thead><tr><th>SONG NAME</th><th>COVERING ARTIST</th><th>DATE</th><th>YEAR</th><th></th></tr></thead><tbody>${rows.map(row=>`<tr><td><span>${esc(row.song)}</span>${hottestBadges(row)}</td><td>${profileName(row.artist)}</td><td>${displayDate(row,{short:true})}</td><td>${year(row)}</td><td><button class="watch-btn" data-id="${esc(row.youtubeId)}" data-song="${esc(row.song)}" data-artist="${esc(row.artist)}" data-original="${esc(row.original)}" data-year="${year(row)}" aria-label="Watch ${esc(row.song)}">▶</button></td></tr>`).join('')}</tbody></table></div>`;
}
function openArtist(name){
  name=canonicalArtistName(name);
  const key=artistKey(name);
  const own=covers.filter(row=>artistKey(row.artist)===key).sort(compareNewest);
  const covered=covers.filter(row=>artistKey(row.original)===key).sort(compareNewest);
  const last=own[0]||null, status=pitchStatus(last), profile=$('#artistProfile');
  const age=last&&exactDate(last)?elapsed(last.date)?.label:'Exact date unavailable';
  const referrer=new URL(document.referrer||location.href,location.href);
  const backHref=referrer.origin===location.origin&&referrer.pathname!==location.pathname?`${referrer.pathname}${referrer.search}${referrer.hash}`:'artists.html';
  profile.innerHTML=`<a class="profile-back" href="${esc(backHref)}">← BACK</a><div class="profile-title"><div><p class="eyebrow">ARTIST HISTORY</p><h2>${esc(name)}</h2></div>${pitchBadge(status)}</div>
    <div class="profile-stats"><article><span>SESSIONS</span><strong>${own.length}</strong></article><article><span>LAST IN THE STUDIO</span><strong>${displayDate(last)}</strong><small>${last?esc(age):'No sessions recorded'}</small></article><article><span>PITCH STATUS</span><strong class="status-value ${status.className}">${esc(status.label)}</strong><small>${last?`${own.length} ${own.length===1?'session':'sessions'} in this archive`:'Studio history not found'}</small></article></div>
    <section class="profile-block"><div class="section-head"><div><p class="eyebrow">THEIR OWN LIKE A VERSION SESSIONS</p><h3>When they were <em>in studio.</em></h3></div></div>${sessionTable(own)}</section>
    <section class="profile-block"><div class="section-head"><div><p class="eyebrow">COVERS OF THEIR SONGS</p><h3>Who covered <em>their music?</em></h3></div></div>${coveredSongsTable(covered)}</section>
    <section class="profile-block all-appearances"><div class="section-head"><div><p class="eyebrow">FULL ARTIST DATABASE</p><h3>Every listed <em>appearance.</em></h3></div></div><div class="appearance-list">${own.map(row=>`<article><span class="appearance-type">COVERING ARTIST</span><strong class="appearance-song">${esc(row.song)}${hottestBadges(row)}</strong><span>Originally recorded by ${profileName(row.original)}</span><time>${displayDate(row,{short:true})} · ${year(row)}</time></article>`).join('')}${covered.map(row=>`<article><span class="appearance-type">ORIGINAL ARTIST</span><strong class="appearance-song">${esc(row.song)}${hottestBadges(row)}</strong><span>Covered by ${profileName(row.artist)}</span><time>${displayDate(row,{short:true})} · ${year(row)}</time></article>`).join('')}${!own.length&&!covered.length?'<p class="empty-note">No entries yet.</p>':''}</div></section>`;
  profile.classList.remove('profile-empty');
  profile.querySelectorAll('.watch-btn').forEach(button=>button.addEventListener('click',()=>openVideo(button)));
}
function initLookup(){
  const input=$('#lookupSearch'), suggestions=$('#artistSuggestions');
  if(!input||!suggestions)return;
  const names=[...new Set(covers.flatMap(row=>[row.artist,row.original]).filter(Boolean).map(canonicalArtistName))].sort((a,b)=>a.localeCompare(b));
  function render(){
    const q=input.value.trim().toLowerCase();
    if(!q){suggestions.innerHTML='';return;}
    const matches=names.filter(name=>name.toLowerCase().includes(q)).slice(0,8);
    suggestions.innerHTML=matches.map(name=>`<button class="suggestion" data-name="${esc(name)}">${esc(name)}<span>${covers.filter(row=>artistKey(row.artist)===artistKey(name)).length} sessions</span></button>`).join('');
    if(!matches.length)suggestions.innerHTML='<p class="empty-note">No artists match that name.</p>';
  }
  input.addEventListener('input',render);
  suggestions.addEventListener('click',event=>{const button=event.target.closest('.suggestion');if(button){input.value=button.dataset.name;suggestions.innerHTML='';openArtist(button.dataset.name);}});
  const initial=new URLSearchParams(location.search).get('artist');
  if(initial){input.value=canonicalArtistName(initial);const found=names.find(name=>artistKey(name)===artistKey(initial));if(found)openArtist(found);else render();}
}

function initBooking(){
  if(page!=='booking')return;
  const originalMap=artistsByOriginal();
  const mostCovered=[...originalMap].sort((a,b)=>b[1].length-a[1].length)[0];
  if(mostCovered){$('#mostCoveredCount').textContent=mostCovered[1].length;$('#mostCoveredName').innerHTML=profileName(mostCovered[0]);$('#mostCoveredSub').textContent='covers of their songs';}
  const mostSessions=artistMap().sort((a,b)=>b.sessions.length-a.sessions.length)[0];
  if(mostSessions){const last=mostSessions.sessions[0];$('#returnCount').textContent=mostSessions.sessions.length;$('#returnName').innerHTML=profileName(mostSessions.name);$('#returnSub').textContent=`sessions · last ${displayDate(last,{short:true})}`;}
  const newest=latest(covers);
  if(newest){$('#lastDate').textContent=displayDate(newest,{short:true});$('#lastArtist').innerHTML=profileName(newest.artist);$('#lastSong').innerHTML=`covers “${esc(newest.song)}” · ${profileName(newest.original)}`;$('#lastAgo').textContent=exactDate(newest)?`${elapsed(newest.date).label} ago`:'';}
  const pitchRows=artistMap().map(item=>({...item,last:item.sessions[0]})).filter(item=>exactDate(item.last)&&elapsed(item.last.date).months>=11).sort((a,b)=>a.last.date.localeCompare(b.last.date));
  $('#pitchRows').innerHTML=pitchRows.map(item=>`<tr><td>${profileName(item.name)}</td><td>${item.sessions.length}</td><td>${displayDate(item.last,{short:true})}</td><td>${elapsed(item.last.date).label}</td><td>${pitchBadge(pitchStatus(item.last))}</td><td>${artistLink(item.name,'VIEW PROFILE')}</td></tr>`).join('');
  $('#pitchEmpty').hidden=pitchRows.length>0;
  $('#originalRows').innerHTML=[...originalMap].sort((a,b)=>b[1].length-a[1].length).map(([name,rows])=>`<tr><td>${profileName(name)}</td><td>${rows.length}</td><td>${displayDate(latest(rows),{short:true})}</td><td><a class="mini-link" href="index.html?q=${encodeURIComponent(name)}">VIEW COVERS</a></td></tr>`).join('');
}

function openVideo(button){
  const {id,song,artist,original,year:coverYear}=button.dataset;
  $('#dialogYear').textContent=`LIKE A VERSION · ${coverYear}`;$('#dialogSong').textContent=song;$('#dialogMeta').textContent=`${artist} covers ${original}`;
  $('#youtubeLink').href=id?`https://www.youtube.com/watch?v=${encodeURIComponent(id)}`:`https://www.youtube.com/results?search_query=${encodeURIComponent(`${artist} ${song} Like A Version triple j`)}`;
  $('#dialogVideo').innerHTML=id?`<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1" title="${esc(song)} by ${esc(artist)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`:'<div class="video-missing">No video link yet. Search YouTube to watch.</div>';
  $('#videoDialog').showModal();
}

function boot(){
  Promise.all([
    fetch('data/covers.json').then(response=>{if(!response.ok)throw new Error('Archive unavailable');return response.json();}),
    fetch('data/hottest100.json').then(response=>response.ok?response.json():[]).catch(()=>[]),
    fetch('data/airplay.json').then(response=>response.ok?response.json():null).catch(()=>null)
  ]).then(([rows,chartRows,airplay])=>{
    buildArtistNameIndex(rows);
    covers=dedupeRows(rows);
    buildHottestIndex(chartRows);
    airplayData=airplay;
    const updated=latest(covers);
    if($('#updatedDate')&&updated)$('#updatedDate').textContent=displayDate(updated,{short:true});
    if(page==='covers')initCovers();
    if(page==='artists')initArtists();
    if(page==='lookup')initLookup();
    if(page==='booking')initBooking();
    if(page==='song-finder')initSongFinder();
    if(page==='airplay')initAirplayWatchlist();
  }).catch(()=>{
    const target=$('#coverCount')||$('#artistDirectoryCount');
  if(target)target.textContent='Archive unavailable.';
  });
  const close=$('.dialog-close');
  if(close)close.onclick=()=>$('#videoDialog').close();
  const dialog=$('#videoDialog');
  if(dialog)dialog.addEventListener('close',()=>$('#dialogVideo').innerHTML='');
  document.addEventListener('keydown',event=>{if((event.metaKey||event.ctrlKey)&&event.key.toLowerCase()==='k'){const input=$('#coverSearch');if(input){event.preventDefault();input.focus();}}});
}
initChartTooltips();
boot();
