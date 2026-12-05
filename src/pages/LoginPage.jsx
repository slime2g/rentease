import { useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { ArrowRight, Building2, KeyRound, Mail, LogOut } from 'lucide-react'
import { supabase } from '../lib/supabase.js'
import { useAuth } from '../auth/AuthContext.jsx'

export default function LoginPage() {
  const { session, profile, profileLoading, profileError } = useAuth()
  const navigate = useNavigate()
  const [mode, setMode] = useState('login'), [email, setEmail] = useState(''), [password, setPassword] = useState('')
  const [message, setMessage] = useState(''), [error, setError] = useState(''), [busy, setBusy] = useState(false)
  if (session && profile?.role === 'admin') return <Navigate to="/" replace />
  if (session && profile?.role === 'tenant' && profile.tenant_id) return <Navigate to="/tenant" replace />
  if (session && profileLoading) return <div className="grid min-h-screen place-items-center text-sm text-slate-500">Checking RentEase access…</div>
  async function submit(event) {
    event.preventDefault(); setError(''); setMessage('')
    if (!supabase) { setError('Add your Supabase URL and publishable key to .env.local, then restart the app.'); return }
    setBusy(true)
    const result = mode === 'login'
      ? await supabase.auth.signInWithPassword({ email: email.trim(), password })
      : await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` })
    setBusy(false)
    if (result.error) {
      const rateLimited = result.error.status === 429 || result.error.code === 'over_request_rate_limit'
      setError(rateLimited
        ? 'Too many sign-in requests have come from this network. Please wait a few minutes before trying again. Your password may not have been checked yet.'
        : result.error.message)
    }
    else if (mode === 'recovery') setMessage('If an account exists for that email, a password reset link is on its way.')
    else navigate('/')
  }
  return <main className="grid min-h-screen bg-white lg:grid-cols-2 dark:bg-slate-950">
    <section className="hidden flex-col justify-between bg-[#102a43] p-12 text-white lg:flex">
      <a href="/login" className="flex items-center gap-3 text-xl font-semibold"><span className="grid size-10 place-items-center rounded-xl bg-white/10"><Building2 size={21}/></span>RentEase</a>
      <div className="max-w-lg"><p className="text-sm font-semibold uppercase tracking-[0.2em] text-blue-200">Property management, simplified</p><h1 className="mt-5 text-5xl font-semibold leading-tight">A clearer view of every property.</h1><p className="mt-5 text-lg leading-8 text-blue-100/80">Keep properties, tenants and yearly rent organized in one secure place.</p></div>
      <p className="text-sm text-blue-100/60">Built for landlords in Ghana · GHS · Africa/Accra</p>
    </section>
    <section className="flex items-center justify-center px-6 py-14"><div className="w-full max-w-md">
      <div className="mb-10 flex items-center gap-3 text-lg font-semibold text-slate-900 lg:hidden dark:text-white"><span className="grid size-10 place-items-center rounded-xl bg-blue-900 text-white"><Building2 size={20}/></span>RentEase</div>
      <div className="mb-8 grid size-12 place-items-center rounded-2xl bg-blue-50 text-blue-800 dark:bg-blue-950 dark:text-blue-300">{mode === 'login' ? <KeyRound size={22}/> : <Mail size={22}/>}</div>
      <h2 className="text-3xl font-semibold tracking-tight text-slate-900 dark:text-white">{mode === 'login' ? 'Welcome back' : 'Reset your password'}</h2>
      <p className="mt-2 text-slate-500 dark:text-slate-400">{mode === 'login' ? 'Sign in to your RentEase landlord or tenant account.' : 'We’ll email you a secure password reset link.'}</p>
      {session&&(profile?.role!=='admin'&&(profile?.role!=='tenant'||!profile.tenant_id))&&<div className="mt-6 space-y-3 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200"><p className="font-semibold">This account has no linked RentEase portal access.</p><p>{profileError||'Ask your landlord to send you a tenant portal invitation, then sign in with that email address.'}</p><button type="button" onClick={()=>supabase?.auth.signOut()} className="inline-flex items-center gap-2 font-medium underline"><LogOut size={15}/>Sign out and try another account</button></div>}
      <form onSubmit={submit} className="mt-8 space-y-5">
        <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Email address<input required type="email" autoComplete="email" value={email} onChange={e=>setEmail(e.target.value)} className="form-input mt-2" placeholder="you@example.com"/></label>
        {mode === 'login' && <label className="block text-sm font-medium text-slate-700 dark:text-slate-300">Password<input required type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} className="form-input mt-2" placeholder="Enter your password"/></label>}
        {error && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-700 dark:bg-rose-950/50 dark:text-rose-300">{error}</p>}
        {message && <p role="status" className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">{message}</p>}
        <button disabled={busy} className="flex w-full items-center justify-center gap-2 rounded-xl bg-blue-900 px-4 py-3 font-medium text-white transition hover:bg-blue-800 disabled:opacity-60">{busy?'Please wait…':mode==='login'?'Sign in':'Send reset link'}{!busy&&<ArrowRight size={17}/>}</button>
      </form>
      <button onClick={()=>{setMode(mode==='login'?'recovery':'login');setError('');setMessage('')}} className="mt-6 text-sm font-medium text-blue-800 hover:underline dark:text-blue-300">{mode==='login'?'Forgot password?':'Back to sign in'}</button>
      <p className="mt-10 text-xs leading-5 text-slate-400">Accounts are provided by RentEase; public registration is disabled.</p>
    </div></section>
  </main>
}
