import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router-dom'
import { Bell, Building2, CalendarDays, ChartNoAxesCombined, ChevronDown, CircleDollarSign, ClipboardList, FileCheck2, LayoutDashboard, LogOut, Mail, Menu, Moon, Receipt, Search, Settings, Sun, Trash2, Users, Wrench, X } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { useAuth } from '../auth/AuthContext.jsx'

const groups = [
  { title:'Workspace', links:[['Dashboard','/',LayoutDashboard],['Properties','/properties',Building2],['Rooms','/rooms',ClipboardList],['Tenants','/tenants',Users],['Agreements','/agreements',FileCheck2]] },
  { title:'Rent & finances', links:[['Payments','/payments',CircleDollarSign],['Rent schedule','/schedule',CalendarDays],['Calendar','/calendar',CalendarDays],['Reports','/reports',ChartNoAxesCombined],['Expenses','/expenses',Receipt],['Maintenance','/maintenance',Wrench]] },
  { title:'Manage', links:[['Message history','/message-history',Mail],['Trash','/trash',Trash2],['Settings','/settings',Settings]] },
]

export default function AppLayout() {
  const [mobileOpen,setMobileOpen]=useState(false), [profileOpen,setProfileOpen]=useState(false)
  const [dark,setDark]=useState(()=>localStorage.getItem('rentease-theme')==='dark')
  const {profile}=useAuth(), navigate=useNavigate()
  useEffect(()=>{document.documentElement.classList.toggle('dark',dark)},[dark])
  function toggleTheme(){const next=!dark;setDark(next);localStorage.setItem('rentease-theme',next?'dark':'light')}
  async function logout(){await supabase?.auth.signOut();navigate('/login')}
  const sidebar=<>
    <div className="flex h-[76px] items-center gap-3 border-b border-slate-200 px-6 dark:border-slate-800"><span className="grid size-10 place-items-center rounded-xl bg-blue-900 text-white"><Building2 size={21}/></span><div><p className="font-semibold text-slate-900 dark:text-white">RentEase</p><p className="text-xs text-slate-500">Property management</p></div></div>
    <nav className="flex-1 space-y-7 overflow-y-auto px-4 py-6">{groups.map(group=><div key={group.title}><p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-400">{group.title}</p><div className="space-y-1">{group.links.map(([label,to,Icon])=><NavLink key={to} to={to} end={to==='/'} onClick={()=>setMobileOpen(false)} className={({isActive})=>`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${isActive?'bg-blue-50 font-semibold text-blue-900 dark:bg-blue-950 dark:text-blue-200':'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`}><Icon size={18} strokeWidth={1.8}/>{label}</NavLink>)}</div></div>)}</nav>
    <div className="m-4 rounded-xl bg-slate-100 p-4 dark:bg-slate-800"><p className="text-sm font-semibold text-slate-800 dark:text-slate-100">RentEase setup</p><p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">Your property data stays private in your Supabase account.</p></div>
  </>
  return <div className="min-h-screen bg-slate-50 dark:bg-slate-950">
    <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex dark:border-slate-800 dark:bg-slate-900">{sidebar}</aside>
    {mobileOpen&&<div className="fixed inset-0 z-50 lg:hidden"><button className="absolute inset-0 bg-slate-950/40" aria-label="Close menu" onClick={()=>setMobileOpen(false)}/><aside className="absolute inset-y-0 left-0 flex w-[min(20rem,85vw)] flex-col bg-white shadow-xl dark:bg-slate-900">{sidebar}<button onClick={()=>setMobileOpen(false)} className="absolute right-4 top-5 rounded-lg p-2 text-slate-500"><X size={18}/></button></aside></div>}
    <div className="lg:pl-64"><header className="sticky top-0 z-20 flex h-[76px] items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur sm:px-8 dark:border-slate-800 dark:bg-slate-900/90">
      <div className="flex items-center gap-3"><button onClick={()=>setMobileOpen(true)} className="rounded-lg p-2 text-slate-600 lg:hidden dark:text-slate-300" aria-label="Open navigation"><Menu size={21}/></button><div className="hidden items-center gap-2 rounded-xl bg-slate-100 px-3 py-2 text-sm text-slate-400 sm:flex dark:bg-slate-800"><Search size={16}/><input aria-label="Search" placeholder="Search RentEase…" className="w-40 bg-transparent outline-none placeholder:text-slate-400" onKeyDown={e=>{if(e.key==='Enter')navigate('/tenants?q='+encodeURIComponent(e.currentTarget.value))}}/></div><p className="text-sm text-slate-500 sm:hidden">RentEase workspace</p></div>
      <div className="flex items-center gap-1 sm:gap-2"><button onClick={toggleTheme} className="rounded-lg p-2.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800" aria-label={dark?'Switch to light mode':'Switch to dark mode'}>{dark?<Sun size={19}/>:<Moon size={19}/>}</button><button onClick={()=>navigate('/notifications')} className="relative rounded-lg p-2.5 text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800" aria-label="Notifications"><Bell size={19}/></button>
        <div className="relative ml-1"><button onClick={()=>setProfileOpen(!profileOpen)} className="flex items-center gap-2 rounded-xl p-1.5 hover:bg-slate-100 dark:hover:bg-slate-800"><span className="grid size-9 place-items-center rounded-full bg-blue-100 text-sm font-semibold text-blue-900 dark:bg-blue-950 dark:text-blue-200">{(profile?.full_name||'L').slice(0,1).toUpperCase()}</span><span className="hidden max-w-32 text-left sm:block"><span className="block truncate text-sm font-medium text-slate-800 dark:text-slate-100">{profile?.full_name||'Landlord'}</span><span className="block text-xs text-slate-500">Administrator</span></span><ChevronDown size={15} className="hidden text-slate-400 sm:block"/></button>
        {profileOpen&&<div className="absolute right-0 top-12 w-56 rounded-xl border border-slate-200 bg-white p-1.5 shadow-lg dark:border-slate-700 dark:bg-slate-800"><div className="border-b border-slate-100 px-3 py-2 text-xs text-slate-500 dark:border-slate-700">{profile?.email}</div><button onClick={logout} className="flex w-full items-center gap-2 rounded-lg px-3 py-2.5 text-sm text-rose-700 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-950/30"><LogOut size={16}/>Sign out</button></div>}</div>
      </div>
    </header><main className="mx-auto max-w-[1600px] p-4 sm:p-8"><Outlet/></main></div>
  </div>
}
