import { useCallback, useEffect, useMemo, useState } from 'react'
import { BrowserRouter, NavLink, Route, Routes, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  ArrowDown, ArrowLeft, ArrowRight, ArrowUp, BarChart3, Bell, CalendarDays,
  Check, CheckCircle2, ChevronDown, CircleHelp, Clipboard, Compass, Copy,
  CreditCard, Download, IndianRupee, LayoutDashboard, Link2, LogOut, Map,
  MapPin, Menu, Moon, MoreHorizontal, Plus, RefreshCw, Route as RouteIcon,
  Settings2, Share2, Sun, Trash2, TrendingUp, UserPlus, Users, Wallet, X,
} from 'lucide-react'
import { Bar, BarChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { createCloudTrip, ensureCloudSession, isCloudEnabled, joinCloudTrip, loadCloudTrips, refreshCloudTrip, saveCloudTrip } from './lib/backend'
import './App.css'

const STORE_KEY = 'safarkhata-v2-trips'
const USER_KEY = 'safarkhata-v2-user'
const money = (cents, currency = 'INR') => new Intl.NumberFormat('en-IN', { style: 'currency', currency, maximumFractionDigits: 2 }).format((cents || 0) / 100)
const uid = () => crypto.randomUUID()
const dateNow = () => new Date().toISOString()
const toCents = value => Math.round(Number(value) * 100)
const formatDate = value => value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'Not set'
const safeParse = (value, fallback) => { try { return JSON.parse(value) ?? fallback } catch { return fallback } }

function readTrips() { return safeParse(localStorage.getItem(STORE_KEY), []) }
function writeTrips(trips) { localStorage.setItem(STORE_KEY, JSON.stringify(trips)) }
function makeCode() { return Math.random().toString(36).slice(2, 8).toUpperCase() }
function eligibleMembers(trip, date) {
  const at = new Date(`${date}T23:59:59`).getTime()
  return trip.members.filter(member => new Date(member.joinedAt).getTime() <= at && (!member.leftAt || new Date(member.leftAt).getTime() >= new Date(`${date}T00:00:00`).getTime()))
}
function splitEqual(total, ids) {
  const result = {}
  if (!ids.length) return result
  const base = Math.floor(total / ids.length)
  let remainder = total - base * ids.length
  ids.forEach(id => { result[id] = base + (remainder-- > 0 ? 1 : 0) })
  return result
}
function calculateBalances(trip) {
  const balances = Object.fromEntries(trip.members.map(member => [member.id, 0]))
  for (const expense of trip.expenses) {
    balances[expense.payerId] = (balances[expense.payerId] || 0) + expense.amountCents
    for (const [memberId, amount] of Object.entries(expense.shares || {})) balances[memberId] = (balances[memberId] || 0) - amount
  }
  return balances
}
function simplifyDebts(balances) {
  const creditors = [], debtors = []
  Object.entries(balances).forEach(([id, amount]) => {
    if (amount > 0) creditors.push({ id, amount })
    if (amount < 0) debtors.push({ id, amount: -amount })
  })
  creditors.sort((a, b) => b.amount - a.amount)
  debtors.sort((a, b) => b.amount - a.amount)
  const transfers = []
  let i = 0, j = 0
  while (i < debtors.length && j < creditors.length) {
    const amount = Math.min(debtors[i].amount, creditors[j].amount)
    if (amount > 0) transfers.push({ from: debtors[i].id, to: creditors[j].id, amount })
    debtors[i].amount -= amount; creditors[j].amount -= amount
    if (debtors[i].amount === 0) i++
    if (creditors[j].amount === 0) j++
  }
  return transfers
}
function computeAnalytics(trip) {
  const categories = {}, days = {}, consumed = Object.fromEntries(trip.members.map(member => [member.id, 0])), paid = Object.fromEntries(trip.members.map(member => [member.id, 0]))
  let total = 0
  trip.expenses.forEach(expense => {
    total += expense.amountCents
    categories[expense.category] = (categories[expense.category] || 0) + expense.amountCents
    days[expense.date] = (days[expense.date] || 0) + expense.amountCents
    paid[expense.payerId] = (paid[expense.payerId] || 0) + expense.amountCents
    Object.entries(expense.shares || {}).forEach(([id, amount]) => { consumed[id] = (consumed[id] || 0) + amount })
  })
  return { total, categories: Object.entries(categories).map(([name, value]) => ({ name, value: value / 100 })), days: Object.entries(days).sort(([a], [b]) => a.localeCompare(b)).map(([date, value]) => ({ date: new Date(`${date}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }), amount: value / 100 })), consumed, paid }
}

function App() {
  const [trips, setTrips] = useState(readTrips)
  const [user, setUser] = useState(() => safeParse(localStorage.getItem(USER_KEY), null) || { id: uid(), name: '' })
  const [theme, setTheme] = useState(() => localStorage.getItem('safarkhata-theme') || 'light')
  const [cloudStatus, setCloudStatus] = useState(isCloudEnabled ? 'Connecting to cloud' : 'Saved on this device')
  const [cloudError, setCloudError] = useState('')

  useEffect(() => { document.documentElement.dataset.theme = theme; localStorage.setItem('safarkhata-theme', theme) }, [theme])
  useEffect(() => { writeTrips(trips) }, [trips])
  useEffect(() => { localStorage.setItem(USER_KEY, JSON.stringify(user)) }, [user])
  useEffect(() => {
    if (!isCloudEnabled) return
    let active = true
    ;(async () => {
      try {
        const cloudUser = await ensureCloudSession()
        if (!active) return
        setUser(current => ({ ...current, id: cloudUser.id }))
        const remote = await loadCloudTrips()
        if (!active) return
        setTrips(current => {
          const merged = [...remote]
          current.filter(local => !remote.some(item => item.id === local.id)).forEach(item => merged.push(item))
          return merged
        })
        setCloudStatus('Cloud connected')
      } catch (error) { if (active) { setCloudStatus('Offline mode'); setCloudError(error.message) } }
    })()
    return () => { active = false }
  }, [])

  const persistTrip = useCallback(async trip => {
    setTrips(current => current.map(item => item.id === trip.id ? trip : item))
    if (isCloudEnabled && trip.cloud) {
      try { await saveCloudTrip(trip); setCloudStatus('Cloud synced'); setCloudError('') }
      catch (error) { setCloudStatus('Sync issue'); setCloudError(error.message) }
    }
  }, [])

  const createTrip = useCallback(async payload => {
    const created = { ...payload, id: uid(), inviteCode: makeCode(), createdAt: dateNow(), updatedAt: dateNow(), cloud: isCloudEnabled, closed: false, expenses: [], members: [{ id: user.id, name: user.name || 'Trip admin', role: 'admin', joinedAt: dateNow(), leftAt: null }] }
    if (isCloudEnabled) {
      try { await createCloudTrip(created); setCloudStatus('Cloud synced') }
      catch (error) { created.cloud = false; setCloudStatus('Offline mode'); setCloudError(error.message) }
    }
    setTrips(current => [created, ...current])
    return created
  }, [user])

  const joinTrip = useCallback(async (code, displayName) => {
    if (isCloudEnabled) {
      const remote = await joinCloudTrip(code, displayName)
      setUser(current => ({ ...current, name: displayName }))
      setTrips(current => [remote, ...current.filter(item => item.id !== remote.id)])
      return remote
    }
    const local = trips.find(trip => trip.inviteCode.toLowerCase() === code.trim().toLowerCase())
    if (!local) throw new Error('Invite code not found on this device. Cloud sharing needs Supabase configured.')
    const member = { id: user.id, name: displayName, role: 'member', joinedAt: dateNow(), leftAt: null }
    const updated = { ...local, members: [...local.members.filter(m => m.id !== user.id), member] }
    setUser(current => ({ ...current, name: displayName }))
    await persistTrip(updated)
    return updated
  }, [trips, user, persistTrip])

  return <BrowserRouter><AppShell trips={trips} user={user} setUser={setUser} theme={theme} setTheme={setTheme} cloudStatus={cloudStatus} cloudError={cloudError} createTrip={createTrip} joinTrip={joinTrip} persistTrip={persistTrip} /></BrowserRouter>
}

function AppShell(props) {
  const [mobileNav, setMobileNav] = useState(false)
  const { trips, user, setUser, theme, setTheme, cloudStatus, cloudError, createTrip, joinTrip, persistTrip } = props
  return <div className="app-shell">
    <aside className={`sidebar ${mobileNav ? 'sidebar-open' : ''}`}>
      <div className="brand"><div className="brand-mark"><Compass size={23}/></div><div><strong>Safarkhata</strong><small>SAFAR KA POORA HISAAB</small></div><button className="mobile-close" onClick={() => setMobileNav(false)}><X/></button></div>
      <div className="nav-caption">WORKSPACE</div>
      <nav className="side-nav">
        <NavLink to="/" end onClick={() => setMobileNav(false)}><LayoutDashboard/>Overview</NavLink>
        <NavLink to="/trips" onClick={() => setMobileNav(false)}><Map/>My trips <span className="nav-count">{trips.length}</span></NavLink>
        <NavLink to="/expenses" onClick={() => setMobileNav(false)}><Wallet/>Expenses</NavLink>
        <NavLink to="/settlements" onClick={() => setMobileNav(false)}><ArrowLeftRightIcon/>Settlements</NavLink>
      </nav>
      <div className="sidebar-spacer"/>
      <div className="sidebar-note"><span className="note-icon"><Compass size={18}/></span><strong>Every journey has a story.</strong><p>Keep the memories together and the expenses sorted.</p></div>
      <div className="sidebar-footer"><span className={`status-dot ${cloudStatus.includes('issue') || cloudStatus.includes('Offline') ? 'warn' : ''}`}/><span>{cloudStatus}</span></div>
    </aside>
    {mobileNav && <button className="mobile-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)}/>}
    <main className="main-area">
      <header className="topbar"><div className="topbar-left"><button className="mobile-menu" onClick={() => setMobileNav(true)}><Menu/></button><span className="topbar-kicker">YOUR PERSONAL TRAVEL WORKSPACE</span></div><div className="topbar-actions"><button className="icon-btn" title="Toggle theme" onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}>{theme === 'light' ? <Moon size={18}/> : <Sun size={18}/>}</button><div className="user-chip"><span className="avatar">{(user.name || 'S').slice(0,1).toUpperCase()}</span><span>{user.name || 'Traveller'}</span></div></div></header>
      {cloudError && <div className="sync-warning"><CircleHelp size={16}/><span>{cloudError}</span><button onClick={() => window.location.reload()}>Retry</button></div>}
      <div className="page-wrap"><Routes>
        <Route path="/" element={<Overview trips={trips} user={user} setUser={setUser}/>}/>
        <Route path="/trips" element={<TripsPage trips={trips}/>}/>
        <Route path="/create" element={<CreatePage createTrip={createTrip} user={user} setUser={setUser}/>}/>
        <Route path="/join" element={<JoinPage joinTrip={joinTrip} user={user}/>}/>
        <Route path="/trips/:tripId/*" element={<TripPage trips={trips} user={user} persistTrip={persistTrip}/>}/>
        <Route path="/expenses" element={<AllExpenses trips={trips}/>}/>
        <Route path="/settlements" element={<AllSettlements trips={trips}/>}/>
        <Route path="*" element={<NotFound/>}/>
      </Routes></div>
    </main>
  </div>
}

function ArrowLeftRightIcon() { return <RefreshCw size={18}/> }
function PageHeading({ eyebrow, title, subtitle, action }) { return <div className="page-heading"><div><div className="eyebrow">{eyebrow}</div><h1>{title}</h1>{subtitle && <p>{subtitle}</p>}</div>{action}</div> }
function Overview({ trips, user, setUser }) {
  const navigate = useNavigate()
  const mine = trips.filter(trip => trip.members?.some(member => member.id === user.id))
  const total = mine.reduce((sum, trip) => sum + trip.expenses.reduce((s, e) => s + e.amountCents, 0), 0)
  const active = mine.filter(trip => !trip.closed)
  return <>
    <section className="welcome-row"><div><div className="eyebrow">YOUR TRAVEL SPACE</div><h1>Your journeys, together.</h1><p>Plan trips, bring your people together and keep every expense clear.</p></div><div className="welcome-date"><CalendarDays size={16}/>{new Date().toLocaleDateString('en-IN',{weekday:'long',day:'numeric',month:'long'})}</div></section>
    <section className="hero-banner"><div className="hero-copy"><span className="hero-overline">THE NEXT ADVENTURE STARTS HERE</span><h2>Good trips are better<br/>when everyone is in.</h2><p>Create a shared itinerary, invite your friends and manage group travel expenses in one place.</p><div className="hero-actions"><button className="btn btn-gold" onClick={() => navigate('/create')}><Plus size={18}/>Create a trip</button><button className="btn btn-ghost-light" onClick={() => navigate('/join')}><Link2 size={17}/>Join with code</button></div></div><div className="hero-art"><div className="sun-disc"/><div className="hill hill-back"/><div className="hill hill-front"/><div className="route-line"/><MapPin className="hero-pin" size={36}/><span className="art-label">GO SOMEWHERE<br/>WONDERFUL</span></div><div className="hero-grain"/></section>
    <div className="stats-grid"><StatCard icon={<Map size={19}/>} label="Your trips" value={mine.length} detail={`${active.length} currently active`}/><StatCard icon={<Users size={19}/>} label="Travel companions" value={new Set(mine.flatMap(t => t.members.map(m => m.id))).size} detail="Across all your trips"/><StatCard icon={<Wallet size={19}/>} label="Total recorded spend" value={money(total)} detail="Across your journeys"/></div>
    <section className="section-block"><div className="section-title-row"><div><h2>Recent journeys</h2><p>Your trips and travel activity at a glance.</p></div><button className="text-action" onClick={() => navigate('/trips')}>View all trips <ArrowRight size={16}/></button></div>
      {mine.length ? <div className="trip-card-grid">{mine.slice(0,3).map(trip => <TripCard key={trip.id} trip={trip}/>)}</div> : <EmptyState icon={<Compass size={25}/>} title="Your first adventure awaits" text="Create a trip, add your destinations and bring your group together." action={<button className="btn btn-primary" onClick={() => navigate('/create')}><Plus size={17}/>Create your first trip</button>}/>}
    </section>
  </>
}
function StatCard({icon,label,value,detail}) { return <div className="stat-card"><div className="stat-icon">{icon}</div><span>{label}</span><strong>{value}</strong><small>{detail}</small></div> }
function EmptyState({icon,title,text,action}) { return <div className="empty-state"><div className="empty-icon">{icon}</div><h3>{title}</h3><p>{text}</p>{action}</div> }
function TripCard({trip}) { const total=trip.expenses.reduce((s,e)=>s+e.amountCents,0); return <button className="trip-card" onClick={()=>location.assign(`/trips/${trip.id}`)}><div className="trip-card-art"><span className="trip-card-tag">{trip.closed?'COMPLETED':'YOUR JOURNEY'}</span><Compass size={34}/><span className="trip-art-route">{trip.origin} <ArrowRight size={13}/> {trip.stops.at(-1)?.name || 'Destination'}</span></div><div className="trip-card-body"><div className="trip-card-title"><h3>{trip.name}</h3><span className={`pill ${trip.closed?'pill-muted':'pill-green'}`}>{trip.closed?'Closed':'Active'}</span></div><p><CalendarDays size={14}/>{formatDate(trip.startDate)} – {formatDate(trip.endDate)}</p><div className="trip-card-meta"><span><Users size={14}/>{trip.members.length} members</span><strong>{money(total,trip.currency)}</strong></div></div></button> }
function TripsPage({trips}) { const navigate=useNavigate(); return <><PageHeading eyebrow="YOUR COLLECTION" title="My trips" subtitle="Every plan, every stop, every shared memory." action={<button className="btn btn-primary" onClick={()=>navigate('/create')}><Plus size={17}/>New trip</button>}/>{trips.length?<div className="trip-card-grid all-trips">{trips.map(t=><TripCard key={t.id} trip={t}/>)}</div>:<EmptyState icon={<Map size={25}/>} title="No trips created yet" text="Start planning your next journey." action={<button className="btn btn-primary" onClick={()=>navigate('/create')}>Create a trip</button>}/>}</> }
function CreatePage({createTrip,user,setUser}) {
  const navigate=useNavigate(); const [name,setName]=useState(''); const [origin,setOrigin]=useState(''); const [startDate,setStartDate]=useState(''); const [endDate,setEndDate]=useState(''); const [currency,setCurrency]=useState('INR'); const [error,setError]=useState(''); const [busy,setBusy]=useState(false)
  async function submit(e){e.preventDefault(); if(!user.name.trim()){setError('Enter your name first so your group knows who created the trip.');return} if(endDate<startDate){setError('End date must be on or after the start date.');return} setBusy(true);setError('');try{const trip=await createTrip({name:name.trim(),origin:origin.trim(),startDate,endDate,currency,stops:[],members:[],expenses:[]});navigate(`/trips/${trip.id}`)}catch(err){setError(err.message)}finally{setBusy(false)}}
  return <><button className="back-link" onClick={()=>navigate(-1)}><ArrowLeft size={16}/>Back</button><PageHeading eyebrow="A NEW ADVENTURE" title="Let's plan a journey." subtitle="Start with the essentials. You can shape the route and invite your group next."/><form className="form-card create-form" onSubmit={submit}><FormSection icon={<Compass/>} title="Trip details" subtitle="Give your journey a name and a timeline."/><label className="field-label">Your name<input value={user.name} onChange={e=>setUser({...user,name:e.target.value})} placeholder="What should your companions call you?" required/></label><label className="field-label">Trip name<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Rajasthan road trip" required/></label><label className="field-label">Starting point<input value={origin} onChange={e=>setOrigin(e.target.value)} placeholder="e.g. Patna, Bihar" required/></label><div className="field-grid"><label className="field-label">Start date<input type="date" value={startDate} onChange={e=>setStartDate(e.target.value)} required/></label><label className="field-label">End date<input type="date" min={startDate} value={endDate} onChange={e=>setEndDate(e.target.value)} required/></label></div><label className="field-label">Base currency<select value={currency} onChange={e=>setCurrency(e.target.value)}><option value="INR">INR — Indian Rupee (₹)</option><option value="USD">USD — US Dollar ($)</option><option value="EUR">EUR — Euro (€)</option><option value="GBP">GBP — Pound Sterling (£)</option><option value="AED">AED — UAE Dirham</option></select></label>{error&&<div className="form-error">{error}</div>}<div className="form-actions"><button type="button" className="btn btn-soft" onClick={()=>navigate(-1)}>Cancel</button><button className="btn btn-primary" disabled={busy}>{busy?'Creating…':'Create trip'}<ArrowRight size={17}/></button></div></form></>
}
function FormSection({icon,title,subtitle}) { return <div className="form-section-title"><span>{icon}</span><div><h3>{title}</h3><p>{subtitle}</p></div></div> }
function JoinPage({joinTrip,user}) { const navigate=useNavigate(); const [searchParams]=useSearchParams(); const [code,setCode]=useState(searchParams.get('code')||'');const [name,setName]=useState(user.name||'');const [error,setError]=useState('');const [busy,setBusy]=useState(false); async function submit(e){e.preventDefault();setBusy(true);setError('');try{const trip=await joinTrip(code,name);navigate(`/trips/${trip.id}`)}catch(err){setError(err.message)}finally{setBusy(false)}}return <><button className="back-link" onClick={()=>navigate(-1)}><ArrowLeft size={16}/>Back</button><PageHeading eyebrow="TRAVEL TOGETHER" title="Join a trip" subtitle="Enter the invite code shared by your trip admin."/><form className="form-card narrow-form" onSubmit={submit}><FormSection icon={<UserPlus/>} title="You're invited" subtitle="A few details and you're in."/><label className="field-label">Your name<input value={name} onChange={e=>setName(e.target.value)} required placeholder="Your display name"/></label><label className="field-label">Invite code<input className="code-input" value={code} onChange={e=>setCode(e.target.value.toUpperCase())} required placeholder="e.g. A8K2QZ" maxLength={10}/></label>{error&&<div className="form-error">{error}</div>}<button className="btn btn-primary btn-full" disabled={busy}>{busy?'Joining…':'Join trip'}<ArrowRight size={17}/></button></form></>}
function TripPage({trips,user,persistTrip}) { const {tripId}=useParams();const navigate=useNavigate();const trip=trips.find(t=>t.id===tripId);const [tab,setTab]=useState('overview');const [toast,setToast]=useState('');const [showExpense,setShowExpense]=useState(false);const [showMember,setShowMember]=useState(false);const [showStop,setShowStop]=useState(false);const [refreshing,setRefreshing]=useState(false)
  useEffect(()=>{if(!trip) return;const interval=setInterval(async()=>{if(!trip.cloud)return;try{const latest=await refreshCloudTrip(trip.id);if(latest && new Date(latest.updatedAt)>new Date(trip.updatedAt||0))persistTrip(latest)}catch{}},15000);return()=>clearInterval(interval)},[trip?.id,trip?.updatedAt,trip?.cloud,persistTrip])
  if(!trip)return <EmptyState icon={<MapPin/>} title="Trip not found" text="This trip may have been removed or is not available on this device." action={<button className="btn btn-primary" onClick={()=>navigate('/trips')}>Back to trips</button>}/>
  const update=patch=>persistTrip({...trip,...patch,updatedAt:dateNow()});const balances=calculateBalances(trip);const transfers=simplifyDebts(balances);const total=trip.expenses.reduce((s,e)=>s+e.amountCents,0)
  async function share(){const url=`${location.origin}/join?code=${trip.inviteCode}`;try{await navigator.clipboard.writeText(`Join ${trip.name} on Safarkhata. Invite code: ${trip.inviteCode}\n${url}`);setToast('Invite copied to clipboard')}catch{setToast(`Invite code: ${trip.inviteCode}`)}setTimeout(()=>setToast(''),3000)}
  async function refresh(){setRefreshing(true);try{const latest=await refreshCloudTrip(trip.id);if(latest)await persistTrip(latest);setToast('Trip refreshed')}catch{setToast('Could not refresh right now')}finally{setRefreshing(false);setTimeout(()=>setToast(''),2500)}}
  return <><button className="back-link" onClick={()=>navigate('/trips')}><ArrowLeft size={16}/>All trips</button><div className="trip-detail-hero"><div><div className="eyebrow">{trip.closed?'COMPLETED JOURNEY':'YOUR JOURNEY'}</div><h1>{trip.name}</h1><p><MapPin size={15}/>{trip.origin} <span>·</span> <CalendarDays size={15}/>{formatDate(trip.startDate)} – {formatDate(trip.endDate)}</p><div className="trip-hero-tags"><span>{trip.members.length} travellers</span><span>{trip.stops.length} stops</span><span>{money(total,trip.currency)} recorded</span></div></div><div className="trip-detail-actions"><button className="btn btn-light-outline" onClick={refresh} disabled={refreshing}><RefreshCw size={16} className={refreshing?'spin':''}/>Refresh</button><button className="btn btn-gold" onClick={share}><Share2 size={16}/>Invite group</button></div></div>
    <div className="trip-tabs">{[['overview','Overview'],['itinerary','Itinerary'],['members','Members'],['expenses','Expenses'],['settlement','Settlement'],['insights','Insights']].map(([key,label])=><button key={key} className={tab===key?'selected':''} onClick={()=>setTab(key)}>{label}</button>)}</div>
    {tab==='overview'&&<TripOverview trip={trip} balances={balances} transfers={transfers} setTab={setTab} setShowExpense={setShowExpense}/>}
    {tab==='itinerary'&&<Itinerary trip={trip} update={update} setShowStop={setShowStop}/>}
    {tab==='members'&&<Members trip={trip} update={update} user={user} setShowMember={setShowMember}/>}
    {tab==='expenses'&&<Expenses trip={trip} setShowExpense={setShowExpense}/>}
    {tab==='settlement'&&<Settlement trip={trip} balances={balances} transfers={transfers}/>}
    {tab==='insights'&&<Insights trip={trip}/>}
    {toast&&<div className="toast"><CheckCircle2 size={17}/>{toast}</div>}
    {showExpense&&<ExpenseModal trip={trip} close={()=>setShowExpense(false)} update={update}/>}
    {showMember&&<MemberModal trip={trip} close={()=>setShowMember(false)} update={update}/>}
    {showStop&&<StopModal trip={trip} close={()=>setShowStop(false)} update={update}/>}
  </>
}
function TripOverview({trip,balances,transfers,setTab,setShowExpense}) { const total=trip.expenses.reduce((s,e)=>s+e.amountCents,0);return <><div className="detail-stats"><StatCard icon={<Wallet/>} label="Trip spend" value={money(total,trip.currency)} detail={`${trip.expenses.length} expenses recorded`}/><StatCard icon={<Users/>} label="Group size" value={trip.members.length} detail={`${trip.members.filter(m=>!m.leftAt).length} currently travelling`}/><StatCard icon={<RouteIcon/>} label="Route stops" value={trip.stops.length} detail="Planned destinations"/></div><div className="two-column"><section className="panel"><div className="panel-heading"><div><h2>Journey at a glance</h2><p>Your planned route so far.</p></div><button className="text-action" onClick={()=>setTab('itinerary')}>Edit route <ArrowRight size={15}/></button></div>{trip.stops.length?<RoutePreview trip={trip}/>:<EmptyState icon={<MapPin/>} title="Your route is waiting" text="Add destinations and choose how you'll travel between each stop." action={<button className="btn btn-primary" onClick={()=>setTab('itinerary')}>Plan itinerary</button>}/>}</section><section className="panel"><div className="panel-heading"><div><h2>Quick actions</h2><p>Keep the group moving.</p></div></div><div className="quick-actions"><button onClick={()=>setTab('itinerary')}><span><MapPin/></span><div><strong>Plan itinerary</strong><small>Add stops and travel modes</small></div><ArrowRight/></button><button onClick={()=>setShowExpense(true)}><span><Plus/></span><div><strong>Add an expense</strong><small>Record a shared cost</small></div><ArrowRight/></button><button onClick={()=>setTab('members')}><span><Users/></span><div><strong>Manage members</strong><small>Track who's travelling</small></div><ArrowRight/></button></div></section></div><section className="panel"><div className="panel-heading"><div><h2>Group balances</h2><p>Current net position for each traveller.</p></div><button className="text-action" onClick={()=>setTab('settlement')}>View settlement <ArrowRight size={15}/></button></div><BalanceList trip={trip} balances={balances}/></section></> }
function RoutePreview({trip}) {return <div className="route-preview"><div className="route-origin"><span className="route-dot origin-dot"/><div><strong>{trip.origin}</strong><small>Starting point</small></div></div>{trip.stops.map((stop,i)=><div className="route-stop" key={stop.id}><div className="route-connector"><span className="route-line-vertical"/><span className="route-dot"/></div><div className="route-stop-info"><strong>{stop.name}</strong><small>{stop.arrival?formatDate(stop.arrival):'Date not set'} {stop.modeFromPrev?`· ${stop.modeFromPrev}`:''}</small></div></div>)}</div>}
function Itinerary({trip,update,setShowStop}) {const navigate=useNavigate();function move(index,direction){const stops=[...trip.stops];const target=index+direction;if(target<0||target>=stops.length)return;[stops[index],stops[target]]=[stops[target],stops[index]];update({stops})}function remove(id){if(!confirm('Remove this stop from the itinerary?'))return;update({stops:trip.stops.filter(s=>s.id!==id)})}return <section className="panel"><div className="panel-heading"><div><h2>Route & itinerary</h2><p>Origin → stops in travel order. Choose a mode for every leg.</p></div><button className="btn btn-primary" onClick={()=>setShowStop(true)}><Plus size={16}/>Add stop</button></div><div className="route-editor"><div className="route-editor-row origin-row"><div className="route-marker origin-marker"><MapPin size={16}/></div><div className="route-editor-main"><strong>{trip.origin}</strong><small>Trip origin</small></div><span className="pill pill-green">START</span></div>{trip.stops.length===0&&<EmptyState icon={<RouteIcon/>} title="No stops yet" text="Add the first destination to start building your route."/>}{trip.stops.map((stop,i)=><div className="route-editor-item" key={stop.id}><div className="leg-mode"><span className="leg-line"/><span className="leg-mode-label">{stop.modeFromPrev||'Choose mode'}</span></div><div className="route-editor-row"><div className="route-marker"><MapPin size={16}/></div><div className="route-editor-main"><strong>{stop.name}</strong><small>{stop.arrival?`Arrive ${formatDate(stop.arrival)}`:'Arrival date not set'}{stop.duration?` · ${stop.duration} stay`:''}</small>{stop.notes&&<p>{stop.notes}</p>}</div><div className="route-item-tools"><button title="Move up" disabled={i===0} onClick={()=>move(i,-1)}><ArrowUp size={16}/></button><button title="Move down" disabled={i===trip.stops.length-1} onClick={()=>move(i,1)}><ArrowDown size={16}/></button><button title="Remove stop" onClick={()=>remove(stop.id)}><Trash2 size={16}/></button></div></div></div>)}</div><p className="helper-text">Tip: use the arrows to reorder stops. The selected travel mode belongs to the leg arriving at that stop.</p></section>}
function StopModal({trip,close,update}) {const [name,setName]=useState('');const [mode,setMode]=useState('Car / cab');const [arrival,setArrival]=useState('');const [departure,setDeparture]=useState('');const [duration,setDuration]=useState('');const [notes,setNotes]=useState('');function submit(e){e.preventDefault();const stops=[...trip.stops,{id:uid(),name:name.trim(),modeFromPrev:mode,arrival,departure,duration,notes}];update({stops});close()}return <Modal title="Add a destination" close={close}><form onSubmit={submit}><label className="field-label">Destination<input value={name} onChange={e=>setName(e.target.value)} placeholder="City or place name" required autoFocus/></label><label className="field-label">Travel mode from previous stop<select value={mode} onChange={e=>setMode(e.target.value)}>{['Car / cab','Bus','Train','Flight','Bike / two-wheeler','Walking'].map(x=><option key={x}>{x}</option>)}</select></label><div className="field-grid"><label className="field-label">Planned arrival<input type="date" value={arrival} onChange={e=>setArrival(e.target.value)}/></label><label className="field-label">Planned departure<input type="date" value={departure} onChange={e=>setDeparture(e.target.value)}/></label></div><label className="field-label">Duration of stay<input value={duration} onChange={e=>setDuration(e.target.value)} placeholder="e.g. 2 nights"/></label><label className="field-label">Notes<textarea value={notes} onChange={e=>setNotes(e.target.value)} rows="3" placeholder="Hotel, activities, reminders…"/></label><ModalActions close={close} submit="Add destination"/></form></Modal>}
function Members({trip,update,user,setShowMember}) {const active=trip.members.filter(m=>!m.leftAt);function markLeft(member){if(member.id===trip.members[0]?.id){alert('The trip admin cannot leave without transferring ownership.');return}update({members:trip.members.map(m=>m.id===member.id?{...m,leftAt:dateNow()}:m)})}function reactivate(member){update({members:trip.members.map(m=>m.id===member.id?{...m,leftAt:null}:m)})}return <section className="panel"><div className="panel-heading"><div><h2>Travel companions</h2><p>Join and leave dates determine expense eligibility.</p></div><button className="btn btn-primary" onClick={setShowMember}><UserPlus size={16}/>Add member</button></div><div className="member-list">{trip.members.map(member=><div className="member-row" key={member.id}><span className="avatar avatar-large">{member.name.slice(0,1).toUpperCase()}</span><div className="member-info"><strong>{member.name}{member.id===user.id?' (you)':''}</strong><small>{member.role==='admin'?'Trip admin':'Member'} · Joined {new Date(member.joinedAt).toLocaleDateString('en-IN')}</small>{member.leftAt&&<small>Left {new Date(member.leftAt).toLocaleDateString('en-IN')}</small>}</div><span className={`pill ${member.leftAt?'pill-muted':'pill-green'}`}>{member.leftAt?'Inactive':'Active'}</span>{member.role!=='admin'&&<button className="icon-btn subtle" onClick={()=>member.leftAt?reactivate(member):markLeft(member)} title={member.leftAt?'Reactivate':'Mark as left'}>{member.leftAt?<RefreshCw size={16}/>:<LogOut size={16}/>}</button>}</div>)}</div><div className="invite-strip"><div><strong>Invite someone to this trip</strong><small>Share the code {trip.inviteCode} with your group.</small></div><button className="btn btn-soft" onClick={()=>navigator.clipboard?.writeText(`${location.origin}/join?code=${trip.inviteCode}`)}><Copy size={15}/>Copy link</button></div></section>}
function MemberModal({trip,close,update}) {const [name,setName]=useState('');function submit(e){e.preventDefault();update({members:[...trip.members,{id:uid(),name:name.trim(),role:'member',joinedAt:dateNow(),leftAt:null}]});close()}return <Modal title="Add a traveller" close={close}><form onSubmit={submit}><label className="field-label">Member name<input value={name} onChange={e=>setName(e.target.value)} required placeholder="Their name" autoFocus/></label><p className="helper-text">This adds a member to this device's trip data. For cross-device joining, use the invite code with cloud sync configured.</p><ModalActions close={close} submit="Add member"/></form></Modal>}
function Expenses({trip,setShowExpense}) {const sorted=[...trip.expenses].sort((a,b)=>b.date.localeCompare(a.date));return <section className="panel"><div className="panel-heading"><div><h2>Trip expenses</h2><p>All shared costs, in one place.</p></div><button className="btn btn-primary" onClick={setShowExpense}><Plus size={16}/>Add expense</button></div>{sorted.length?<div className="expense-list">{sorted.map(exp=><ExpenseRow key={exp.id} expense={exp} trip={trip}/>)}</div>:<EmptyState icon={<Wallet/>} title="No expenses yet" text="Record the first shared cost to start tracking your group spend." action={<button className="btn btn-primary" onClick={setShowExpense}>Add an expense</button>}/>}</section>}
function ExpenseRow({expense,trip}) {const payer=trip.members.find(m=>m.id===expense.payerId);return <div className="expense-row"><div className="expense-category-icon"><Wallet size={18}/></div><div className="expense-main"><strong>{expense.title}</strong><small>{expense.category} · {formatDate(expense.date)} · Paid by {payer?.name||'Unknown'}</small><small>Split among {Object.keys(expense.shares||{}).length} people · {expense.splitType==='equal'?'Equal split':'Exact amounts'}</small></div><strong className="expense-amount">{money(expense.amountCents,trip.currency)}</strong></div>}
function ExpenseModal({trip,close,update}) {const active=eligibleMembers(trip,new Date().toISOString().slice(0,10));const [title,setTitle]=useState('');const [amount,setAmount]=useState('');const [category,setCategory]=useState('food');const [date,setDate]=useState(new Date().toISOString().slice(0,10));const [payerId,setPayerId]=useState(trip.members.find(m=>!m.leftAt)?.id||'');const [splitType,setSplitType]=useState('equal');const [selected,setSelected]=useState(active.map(m=>m.id));const [exact,setExact]=useState({});const [error,setError]=useState('');const cents=toCents(amount);const shares=splitType==='equal'?splitEqual(cents,selected):Object.fromEntries(selected.map(id=>[id,toCents(exact[id]||0)]));const shareTotal=Object.values(shares).reduce((s,v)=>s+v,0);const eligible=eligibleMembers(trip,date);function toggle(id){setSelected(curr=>curr.includes(id)?curr.filter(x=>x!==id):[...curr,id])}function submit(e){e.preventDefault();if(!Number.isFinite(cents)||cents<=0){setError('Enter a valid amount greater than zero.');return}if(!selected.length){setError('Select at least one person to split this expense.');return}if(splitType==='exact'&&shareTotal!==cents){setError(`Exact shares must add up to ${money(cents,trip.currency)}. Current total: ${money(shareTotal,trip.currency)}.`);return}if(!selected.includes(payerId)){setError('Select the payer from the trip members.');return}const expense={id:uid(),title:title.trim(),amountCents:cents,category,date,payerId,splitType,shares,createdAt:dateNow()};update({expenses:[...trip.expenses,expense]});close()}return <Modal title="Add an expense" close={close}><form onSubmit={submit}><label className="field-label">What was it for?<input value={title} onChange={e=>setTitle(e.target.value)} required placeholder="e.g. Dinner at the lake" autoFocus/></label><div className="field-grid"><label className="field-label">Amount ({trip.currency})<input type="number" min="0.01" step="0.01" value={amount} onChange={e=>setAmount(e.target.value)} required placeholder="0.00"/></label><label className="field-label">Date<input type="date" min={trip.startDate} max={trip.endDate} value={date} onChange={e=>{setDate(e.target.value);setSelected(eligibleMembers(trip,e.target.value).map(m=>m.id))}} required/></label></div><div className="field-grid"><label className="field-label">Category<select value={category} onChange={e=>setCategory(e.target.value)}>{[['stay','Stay'],['food','Food'],['transport','Transport'],['activities','Activities'],['shopping','Shopping'],['other','Other']].map(([v,l])=><option value={v} key={v}>{l}</option>)}</select></label><label className="field-label">Paid by<select value={payerId} onChange={e=>setPayerId(e.target.value)}>{trip.members.map(m=><option value={m.id} key={m.id}>{m.name}</option>)}</select></label></div><div className="split-type-row"><span>Split method</span><div className="segmented"><button type="button" className={splitType==='equal'?'active':''} onClick={()=>setSplitType('equal')}>Equal</button><button type="button" className={splitType==='exact'?'active':''} onClick={()=>setSplitType('exact')}>Exact amounts</button></div></div><div className="split-members"><div className="split-heading"><strong>Who shares this expense?</strong><small>Only members active on this date are preselected.</small></div>{trip.members.map(member=>{const isEligible=eligible.some(m=>m.id===member.id);return <div className={`split-member ${!isEligible?'not-eligible':''}`} key={member.id}><label><input type="checkbox" checked={selected.includes(member.id)} onChange={()=>toggle(member.id)}/><span>{member.name}</span></label>{splitType==='exact'&&selected.includes(member.id)&&<input className="exact-input" type="number" min="0" step="0.01" placeholder="0.00" value={exact[member.id]||''} onChange={e=>setExact({...exact,[member.id]:e.target.value})}/>} {!isEligible&&<small>Outside active dates</small>}</div>})}</div>{splitType==='equal'&&<div className="split-total">Each person pays approximately <strong>{money(selected.length?Math.floor(cents/selected.length):0,trip.currency)}</strong>; remainder is distributed one cent at a time.</div>}{splitType==='exact'&&<div className={`split-total ${shareTotal!==cents?'total-error':''}`}>Assigned {money(shareTotal,trip.currency)} of {money(cents,trip.currency)}</div>}{error&&<div className="form-error">{error}</div>}<ModalActions close={close} submit="Save expense"/></form></Modal>}
function BalanceList({trip,balances}) {return <div className="balance-list">{trip.members.map(member=>{const value=balances[member.id]||0;return <div className="balance-row" key={member.id}><span className="avatar">{member.name.slice(0,1).toUpperCase()}</span><strong>{member.name}</strong><span className={value>0?'positive':value<0?'negative':'neutral'}>{value>0?`Gets back ${money(value,trip.currency)}`:value<0?`Owes ${money(-value,trip.currency)}`:'Settled up'}</span></div>})}</div>}
function Settlement({trip,balances,transfers}) {const navigate=useNavigate();return <><section className="panel"><div className="panel-heading"><div><h2>Settlement plan</h2><p>Suggested payments to clear everyone's net balance.</p></div><span className="pill pill-green">{transfers.length} transfers</span></div><BalanceList trip={trip} balances={balances}/>{transfers.length?<div className="settlement-list">{transfers.map((t,i)=><div className="settlement-row" key={i}><span className="avatar">{trip.members.find(m=>m.id===t.from)?.name.slice(0,1)}</span><strong>{trip.members.find(m=>m.id===t.from)?.name}</strong><ArrowRight className="settlement-arrow"/><span className="avatar">{trip.members.find(m=>m.id===t.to)?.name.slice(0,1)}</span><strong>{trip.members.find(m=>m.id===t.to)?.name}</strong><b>{money(t.amount,trip.currency)}</b></div>)}</div>:<EmptyState icon={<CheckCircle2/>} title="Everyone is settled" text="There are no outstanding payments based on recorded expenses."/>}</section><div className="helper-banner"><CircleHelp size={18}/><p>Settlement is calculated from each expense's payer and assigned shares. Transfers are simplified to avoid unnecessary circular payments.</p></div></>}
function Insights({trip}) {const data=computeAnalytics(trip);const colors=['#315b49','#d5a45b','#c87960','#81977e','#7894a0','#9d8b70'];return <><div className="detail-stats"><StatCard icon={<Wallet/>} label="Total trip cost" value={money(data.total,trip.currency)} detail={`${trip.expenses.length} recorded expenses`}/><StatCard icon={<TrendingUp/>} label="Average per traveller" value={money(trip.members.length?Math.round(data.total/trip.members.length):0,trip.currency)} detail="Based on group size"/><StatCard icon={<Users/>} label="Participants" value={trip.members.length} detail="Including inactive members"/></div><div className="chart-grid"><section className="panel chart-panel"><div className="panel-heading"><div><h2>Spending by category</h2><p>Where the trip budget went.</p></div></div>{data.categories.length?<ResponsiveContainer width="100%" height={260}><PieChart><Pie data={data.categories} dataKey="value" nameKey="name" innerRadius={65} outerRadius={95} paddingAngle={3}>{data.categories.map((entry,i)=><Cell key={entry.name} fill={colors[i%colors.length]}/>)}</Pie><Tooltip formatter={v=>money(v*100,trip.currency)}/></PieChart></ResponsiveContainer>:<ChartEmpty/>}{data.categories.map((c,i)=><div className="legend-row" key={c.name}><span style={{background:colors[i%colors.length]}}/>{c.name}<strong>{money(c.value*100,trip.currency)}</strong></div>)}</section><section className="panel chart-panel"><div className="panel-heading"><div><h2>Daily spending</h2><p>Expense totals by date.</p></div></div>{data.days.length?<ResponsiveContainer width="100%" height={280}><BarChart data={data.days}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)"/><XAxis dataKey="date" tick={{fill:'var(--muted)',fontSize:11}} axisLine={false} tickLine={false}/><YAxis tick={{fill:'var(--muted)',fontSize:11}} axisLine={false} tickLine={false}/><Tooltip formatter={v=>money(v*100,trip.currency)}/><Bar dataKey="amount" fill="#315b49" radius={[6,6,0,0]}/></BarChart></ResponsiveContainer>:<ChartEmpty/>}</section></div><section className="panel"><div className="panel-heading"><div><h2>Paid vs. consumed</h2><p>What each person paid compared with their assigned share.</p></div></div><div className="table-wrap"><table><thead><tr><th>Member</th><th>Paid</th><th>Consumed</th><th>Net</th></tr></thead><tbody>{trip.members.map(m=><tr key={m.id}><td>{m.name}</td><td>{money(data.paid[m.id],trip.currency)}</td><td>{money(data.consumed[m.id],trip.currency)}</td><td className={(data.paid[m.id]-data.consumed[m.id])>=0?'positive':'negative'}>{money(data.paid[m.id]-data.consumed[m.id],trip.currency)}</td></tr>)}</tbody></table></div></section></>}
function ChartEmpty(){return <div className="chart-empty"><BarChart3 size={26}/><span>Expenses will appear here once added.</span></div>}
function AllExpenses({trips}) {const navigate=useNavigate();const rows=trips.flatMap(trip=>trip.expenses.map(expense=>({trip,expense}))).sort((a,b)=>b.expense.date.localeCompare(a.expense.date));return <><PageHeading eyebrow="SHARED COSTS" title="Expenses" subtitle="A combined view of recorded trip spending."/>{rows.length?<section className="panel"><div className="expense-list">{rows.map(({trip,expense})=><div key={expense.id} className="expense-row clickable" onClick={()=>navigate(`/trips/${trip.id}`)}><div className="expense-category-icon"><Wallet/></div><div className="expense-main"><strong>{expense.title}</strong><small>{trip.name} · {formatDate(expense.date)}</small></div><strong className="expense-amount">{money(expense.amountCents,trip.currency)}</strong></div>)}</div></section>:<EmptyState icon={<Wallet/>} title="No expenses recorded" text="Expenses you add to your trips will appear here." action={<button className="btn btn-primary" onClick={()=>navigate('/create')}>Create a trip</button>}/>}</>}
function AllSettlements({trips}) {const rows=trips.map(trip=>({trip,transfers:simplifyDebts(calculateBalances(trip))}));return <><PageHeading eyebrow="CLEAR THE TAB" title="Settlements" subtitle="See who owes whom across your trips."/>{rows.length?rows.map(({trip,transfers})=><section className="panel settlement-panel" key={trip.id}><div className="panel-heading"><div><h2>{trip.name}</h2><p>{trip.members.length} travellers · {transfers.length} suggested payments</p></div><span className="pill pill-green">{trip.closed?'Closed':'Active'}</span></div>{transfers.length?transfers.map((t,i)=><div className="settlement-row" key={i}><strong>{trip.members.find(m=>m.id===t.from)?.name}</strong><ArrowRight className="settlement-arrow"/><strong>{trip.members.find(m=>m.id===t.to)?.name}</strong><b>{money(t.amount,trip.currency)}</b></div>):<p className="muted-copy">No outstanding payments.</p>}</section>):<EmptyState icon={<CreditCard/>} title="Nothing to settle yet" text="Create a trip and record expenses to see suggested payments."/>}</>}
function Modal({title,close,children}) {return <div className="modal-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)close()}}><div className="modal"><div className="modal-header"><h2>{title}</h2><button className="icon-btn" onClick={close}><X size={19}/></button></div>{children}</div></div>}
function ModalActions({close,submit}) {return <div className="modal-actions"><button type="button" className="btn btn-soft" onClick={close}>Cancel</button><button type="submit" className="btn btn-primary">{submit}<Check size={16}/></button></div>}
function NotFound(){const navigate=useNavigate();return <EmptyState icon={<CircleHelp/>} title="Page not found" text="That page doesn't exist." action={<button className="btn btn-primary" onClick={()=>navigate('/')}>Go to overview</button>}/>}

export default App
