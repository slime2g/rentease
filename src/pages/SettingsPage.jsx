import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, LockKeyhole, Mail, MapPin, Save, ShieldCheck, UserRound } from 'lucide-react'
import { useAuth } from '../auth/AuthContext.jsx'
import { Field, Input, Notice, PageHeading, PrimaryButton, SecondaryButton } from '../components/CrudUI.jsx'
import { supabase } from '../lib/supabase.js'

const panel='rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900'
const icon='grid size-10 place-items-center rounded-xl bg-blue-50 text-blue-900 dark:bg-blue-950 dark:text-blue-200'

export default function SettingsPage(){
  const {profile,session,refreshProfile}=useAuth()
  const [name,setName]=useState(''),[phone,setPhone]=useState(''),[savingProfile,setSavingProfile]=useState(false)
  const [password,setPassword]=useState(''),[confirmPassword,setConfirmPassword]=useState(''),[savingPassword,setSavingPassword]=useState(false)
  const [error,setError]=useState(''),[notice,setNotice]=useState('')
  useEffect(()=>{setName(profile?.full_name||'');setPhone(profile?.phone||'')},[profile?.full_name,profile?.phone])

  async function saveAccount(event){
    event.preventDefault();setError('');setNotice('')
    if(!name.trim()){setError('Enter your name.');return}
    setSavingProfile(true)
    const {error:saveError}=await supabase.from('profiles').update({full_name:name.trim(),phone:phone.trim()||null}).eq('id',session.user.id)
    if(saveError)setError(saveError.message)
    else{await refreshProfile();setNotice('Account details saved.')}
    setSavingProfile(false)
  }

  async function changePassword(event){
    event.preventDefault();setError('');setNotice('')
    if(password.length<8){setError('Use at least 8 characters for your new password.');return}
    if(password!==confirmPassword){setError('The passwords do not match.');return}
    setSavingPassword(true)
    const {error:passwordError}=await supabase.auth.updateUser({password})
    if(passwordError)setError(passwordError.message)
    else{setPassword('');setConfirmPassword('');setNotice('Password changed successfully.')}
    setSavingPassword(false)
  }

  return <div className="mx-auto max-w-4xl">
    <PageHeading eyebrow="Your workspace" title="Settings" description="Manage your administrator account, sign-in security, and RentEase preferences."/>
    {(error||notice)&&<div className="mb-5"><Notice tone={error?'error':'success'}>{error||notice}</Notice></div>}
    <div className="space-y-5">
      <section className={panel}>
        <div className="mb-5 flex items-start gap-3"><span className={icon}><UserRound size={19}/></span><div><h2 className="font-semibold text-slate-900 dark:text-white">Administrator account</h2><p className="mt-1 text-sm text-slate-500">These details identify you in your property workspace.</p></div></div>
        <form onSubmit={saveAccount} className="grid gap-4 sm:grid-cols-2">
          <Field label="Full name" required><Input value={name} onChange={e=>setName(e.target.value)} required autoComplete="name"/></Field>
          <Field label="Phone number"><Input type="tel" value={phone} onChange={e=>setPhone(e.target.value)} autoComplete="tel" placeholder="024 123 4567"/></Field>
          <Field label="Sign-in email"><Input type="email" value={session?.user?.email||profile?.email||''} readOnly disabled/><span className="mt-1 block text-xs font-normal text-slate-400">Email changes require confirmation in Supabase. Use the current address for reminders.</span></Field>
          <div className="flex items-end sm:justify-end"><PrimaryButton type="submit" loading={savingProfile}><Save size={15}/>Save account</PrimaryButton></div>
        </form>
      </section>

      <section className={panel}>
        <div className="mb-5 flex items-start gap-3"><span className={icon}><KeyRound size={19}/></span><div><h2 className="font-semibold text-slate-900 dark:text-white">Change password</h2><p className="mt-1 text-sm text-slate-500">Choose a strong password you do not use on other sites.</p></div></div>
        <form onSubmit={changePassword} className="grid gap-4 sm:grid-cols-2">
          <Field label="New password" required><Input type="password" value={password} onChange={e=>setPassword(e.target.value)} required minLength={8} autoComplete="new-password"/></Field>
          <Field label="Confirm new password" required><Input type="password" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} required minLength={8} autoComplete="new-password"/></Field>
          <div className="sm:col-span-2 sm:flex sm:justify-end"><PrimaryButton type="submit" loading={savingPassword}><LockKeyhole size={15}/>Update password</PrimaryButton></div>
        </form>
      </section>

      <section className={panel}>
        <div className="mb-4 flex items-start gap-3"><span className={icon}><ShieldCheck size={19}/></span><div><h2 className="font-semibold text-slate-900 dark:text-white">Privacy and data</h2><p className="mt-1 text-sm text-slate-500">Your rental records are protected by the account’s database access rules.</p></div></div>
        <ul className="space-y-2 text-sm leading-6 text-slate-600 dark:text-slate-300"><li>Only your administrator account can access this workspace’s records.</li><li>Uploaded tenant, agreement, and receipt files are stored in private storage.</li><li>Deleted records can be reviewed in <Link className="font-medium text-blue-800 underline dark:text-blue-300" to="/trash">Trash</Link> before permanent removal.</li></ul>
      </section>

      <section className={panel}>
        <div className="mb-4 flex items-start gap-3"><span className={icon}><MapPin size={19}/></span><div><h2 className="font-semibold text-slate-900 dark:text-white">Regional preferences</h2><p className="mt-1 text-sm text-slate-500">RentEase currently uses these defaults for consistent financial records.</p></div></div>
        <div className="grid gap-3 sm:grid-cols-2"><div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><p className="text-xs text-slate-500">Currency</p><p className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-100">Ghana cedi (GHS)</p></div><div className="rounded-xl bg-slate-50 p-3 dark:bg-slate-800"><p className="text-xs text-slate-500">Time zone</p><p className="mt-1 text-sm font-medium text-slate-800 dark:text-slate-100">Africa/Accra</p></div></div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3"><p className="flex items-center gap-2 text-sm text-slate-500"><Mail size={15}/>Reminder delivery and schedules are managed separately.</p><Link className="inline-flex items-center justify-center rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800" to="/notifications">Open notifications</Link></div>
      </section>
    </div>
  </div>
}
