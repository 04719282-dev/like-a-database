const $ = (s) => document.querySelector(s);
const state = { rows: [], shown: 12, view: 'covers' };
const dateFormat = new Intl.DateTimeFormat('en-AU', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Australia/Sydney' });
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const year = r => Number(r.coveredYear || new Date(`${r.date}T12:00:00Z`).getUTCFullYear());
const sorted = (arr) => [...arr].sort((a,b) => b.date.localeCompare(a.date));

function durationSince(dateStr) {
  const parts = new Intl.DateTimeFormat('en-CA',{timeZone:'Australia/Sydney',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const now = Object.fromEntries(parts.map(p=>[p.type,p.value]));
  const [sy,sm,sd] = dateStr.split('-').map(Number);
  const ty=Number(now.year), tm=Number(now.month), td=Number(now.day);
  if (ty===sy&&tm===sm&&td===sd) return 'today';
  let months=(ty-sy)*12+(tm-sm), dayDiff=td-sd;
  if(dayDiff<0) months--;
  const y=Math.floor(months/12),m=months%12;
  if(y||m) return [y&&`${y}y`,m&&`${m}mo`].filter(Boolean).join(' ')+' ago';
  const d=Math.floor((Date.UTC(ty,tm-1,td)-Date.UTC(sy,sm-1,sd))/86400000);
  return `${Math.max(0,d)}d ago`;
}

function filteredRows() {
  const q = $('#search').value.trim().toLowerCase();
  const yr = $('#yearFilter').value, sort = $('#sort').value;
  let rows = state.rows.filter(r => `${r.song} ${r.artist} ${r.original}`.toLowerCase().includes(q) && (yr === 'all' || String(year(r)) === yr));
  if (sort === 'newest') rows.sort((a,b)=>b.date.localeCompare(a.date));
  if (sort === 'oldest') rows.sort((a,b)=>a.date.localeCompare(b.date));
  if (sort === 'song') rows.sort((a,b)=>a.song.localeCompare(b.song));
  if (sort === 'coverer') rows.sort((a,b)=>a.artist.localeCompare(b.artist));
  return rows;
}

function render() {
  let all = filteredRows();
  if (state.view === 'artists') {
    const map = new Map();
    all.forEach(r => map.set(r.artist, [...(map.get(r.artist)||[]), r]));
    const artists = [...map].map(([name, rows])=>({name, rows:sorted(rows), originals:new Set(rows.map(r=>r.original)).size}));
    const q=$('#search').value.trim().toLowerCase();
    all = artists.filter(a=>a.name.toLowerCase().includes(q));
  }
  const noun=state.view==='artists'?(all.length===1?'artist':'artists'):(all.length===1?'cover':'covers');
  $('#resultCount').textContent = `${all.length} ${noun} found`;
  $('#coverTabCount').textContent = state.rows.length;
  const page = all.slice(0,state.shown);
  if(state.view==='artists'){
    $('#tableHead').innerHTML='<tr><th>COVERING ARTIST</th><th>SESSIONS</th><th>LAST SESSION</th><th>ORIGINALS COVERED</th><th></th></tr>';
    $('#coverRows').innerHTML=page.map(a=>`<tr><td>${esc(a.name)}</td><td>${a.rows.length}</td><td>${year(a.rows[0])}</td><td>${a.originals}</td><td><button class="text-button lookup-btn" data-artist="${esc(a.name)}">DETAILS ↗</button></td></tr>`).join('');
  } else {
    $('#tableHead').innerHTML='<tr><th>SONG NAME</th><th>COVERING ARTIST</th><th>ORIGINALLY RECORDED BY</th><th>YEAR COVERED</th><th></th></tr>';
    $('#coverRows').innerHTML = page.map(r => `<tr><td>${esc(r.song)}</td><td>${esc(r.artist)}</td><td>${esc(r.original)}</td><td>${year(r)}</td><td><button class="watch-btn" data-id="${esc(r.youtubeId)}" data-song="${esc(r.song)}" data-artist="${esc(r.artist)}" data-original="${esc(r.original)}" data-year="${year(r)}" aria-label="Watch ${esc(r.song)}">▶</button></td></tr>`).join('');
  }
  $('#empty').hidden = all.length > 0;
  $('#loadMore').hidden = page.length >= all.length;
  $('#totalCount').textContent = state.rows.length.toLocaleString();
  $('#yearsCount').textContent = `${Math.min(...state.rows.map(year))}–${Math.max(...state.rows.map(year))}`;
  $('#loadMore').onclick = () => { state.shown += 12; render(); };
}

function summary() {
  const originals = new Map(), artists = new Map();
  for (const r of state.rows) {
    originals.set(r.original, [...(originals.get(r.original)||[]), r]);
    artists.set(r.artist, [...(artists.get(r.artist)||[]), r]);
  }
  const topOriginal = [...originals].sort((a,b)=>b[1].length-a[1].length)[0];
  $('#mostCoveredCount').textContent = topOriginal[1].length;
  $('#mostCoveredName').textContent = topOriginal[0];
  $('#mostCoveredSub').textContent = `Most covered original in this archive`;
  const frequent = [...artists].sort((a,b)=>b[1].length-a[1].length)[0];
  $('#returnCount').textContent = frequent[1].length;
  $('#returnName').textContent = frequent[0];
  $('#returnSub').textContent = `sessions · last ${dateFormat.format(new Date(`${sorted(frequent[1])[0].date}T12:00:00Z`))}`;
  const newest = sorted(state.rows)[0];
  $('#lastDate').textContent = dateFormat.format(new Date(`${newest.date}T12:00:00Z`));
  $('#lastArtist').textContent = newest.artist;
  $('#lastSong').textContent = `covers “${newest.song}” · ${newest.original}`;
  $('#lastAgo').textContent = `${durationSince(newest.date)} since their session`;
}

function artistLookup() {
  const q = $('#artistSearch').value.trim().toLowerCase(), box = $('#artistResult');
  if (!q) { box.innerHTML = '<span class="helper">Search an artist for their session count and last visit.</span>'; return; }
  const names = [...new Set(state.rows.flatMap(r => [r.artist, r.original]))];
  const matches = names.filter(n => n.toLowerCase().includes(q)).slice(0,6);
  if (!matches.length) { box.innerHTML = '<span class="helper">No matching artist found in this archive.</span>'; return; }
  const name = matches.sort((a,b)=>a.toLowerCase().indexOf(q)-b.toLowerCase().indexOf(q))[0];
  const sessions = sorted(state.rows.filter(r => r.artist.toLowerCase() === name.toLowerCase()));
  const originals = state.rows.filter(r => r.original.toLowerCase() === name.toLowerCase());
  if (!sessions.length) { box.innerHTML = `<div class="artist-profile"><strong>${esc(name)}</strong><span>${originals.length} original ${originals.length===1?'song':'songs'} covered</span><b>NO COVER SESSION IN THIS VIEW</b></div>`; return; }
  const last = sessions[0];
  box.innerHTML = `<div class="artist-profile"><strong>${esc(name)}</strong><span>${sessions.length} ${sessions.length===1?'session':'sessions'} · ${originals.length} ${originals.length===1?'original covered':'originals covered'}</span><b>LAST SESSION ${dateFormat.format(new Date(`${last.date}T12:00:00Z`))} · ${durationSince(last.date)}</b></div>`;
}

function openVideo(button) {
  const {id,song,artist,original,year:yr} = button.dataset;
  $('#dialogYear').textContent = `LIKE A VERSION · ${yr}`;
  $('#dialogSong').textContent = song;
  $('#dialogMeta').textContent = `${artist} covers ${original}`;
  $('#youtubeLink').href = id ? `https://www.youtube.com/watch?v=${encodeURIComponent(id)}` : `https://www.youtube.com/results?search_query=${encodeURIComponent(`${artist} ${song} Like A Version triple j`)}`;
  $('#dialogVideo').innerHTML = id ? `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(id)}?autoplay=1" title="${esc(song)} by ${esc(artist)}" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>` : '<div class="video-missing">Video link is being matched. Open the YouTube search to watch.</div>';
  $('#videoDialog').showModal();
}

fetch('data/covers.json').then(r=>r.json()).then(rows=>{
  state.rows = rows;
  const years = [...new Set(rows.map(year))].sort((a,b)=>b-a);
  $('#yearFilter').innerHTML += years.map(y=>`<option value="${y}">${y}</option>`).join('');
  summary(); render();
}).catch(()=>$('#resultCount').textContent='Could not load the archive.');

['#search','#yearFilter','#sort'].forEach(s=>$(s).addEventListener('input',()=>{state.shown=12;render();}));
$('#clearFilters').onclick=()=>{$('#search').value='';$('#yearFilter').value='all';$('#sort').value='newest';state.shown=12;render();};
$('#artistSearch').addEventListener('input',artistLookup);
$('#coverRows').addEventListener('click',e=>{const b=e.target.closest('.watch-btn');if(b)openVideo(b);});
$('.dialog-close').onclick=()=>$('#videoDialog').close();
$('#videoDialog').addEventListener('close',()=>$('#dialogVideo').innerHTML='');
document.addEventListener('keydown',e=>{if((e.metaKey||e.ctrlKey)&&e.key.toLowerCase()==='k'){e.preventDefault();$('#search').focus();}});
document.querySelectorAll('.view-switch button').forEach(b=>b.onclick=()=>{
  document.querySelectorAll('.view-switch button').forEach(x=>x.classList.remove('selected'));b.classList.add('selected');
  state.view=b.dataset.view;state.shown=12;
  if (state.view==='artists') { $('#search').placeholder='Search covering artists…'; $('#search').focus(); }
  else $('#search').placeholder='Search songs, artists, originals…';
  render();
});
$('#coverRows').addEventListener('click',e=>{const b=e.target.closest('.lookup-btn');if(b){$('#artistSearch').value=b.dataset.artist;artistLookup();$('#insights').scrollIntoView({behavior:'smooth'});}});
