import { createContext, useContext, useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'

const AuthContext = createContext(null)
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(undefined)
  const [profileLoading, setProfileLoading] = useState(false)
  const [profileError, setProfileError] = useState(null)
  const [loading, setLoading] = useState(true)
  const authUserId = useRef(null)
  useEffect(() => {
    if (!supabase) { setLoading(false); setProfile(null); return }
    let alive = true
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return
      setSession(data.session)
      authUserId.current = data.session?.user?.id || null
      setProfile(data.session ? undefined : null)
      setProfileLoading(Boolean(data.session))
      setLoading(false)
    }).catch(() => { if (alive) setLoading(false) })
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, next) => {
      setSession(next)
      const nextUserId = next?.user?.id || null
      const changed = nextUserId !== authUserId.current
      authUserId.current = nextUserId
      if (!next) { setProfile(null); setProfileLoading(false); setProfileError(null) }
      else if (changed) { setProfile(undefined); setProfileLoading(true); setProfileError(null) }
    })
    return () => { alive = false; subscription.unsubscribe() }
  }, [])
  useEffect(() => {
    if (!supabase || !session?.user?.id) { setProfile(null); setProfileLoading(false); setProfileError(null); return }
    let alive = true
    setProfileLoading(true)
    supabase.from('profiles').select('id,full_name,email,role,tenant_id,phone,timezone').eq('id', session.user.id).maybeSingle()
      .then(({ data, error }) => {
        if (!alive) return
        setProfile(data || null)
        setProfileError(error?.message || null)
        setProfileLoading(false)
      })
      .catch(error => { if (alive) { setProfile(null); setProfileError(error.message); setProfileLoading(false) } })
    return () => { alive = false }
  }, [session?.user?.id])
  const refreshProfile = async () => {
    if (!supabase || !session?.user?.id) return
    const { data, error } = await supabase.from('profiles').select('id,full_name,email,role,tenant_id,phone,timezone').eq('id', session.user.id).maybeSingle()
    if (!error) { setProfile(data || null); setProfileError(null) }
    return { data, error }
  }
  return <AuthContext.Provider value={{ session, profile, profileLoading, profileError, loading, refreshProfile }}>{children}</AuthContext.Provider>
}
export function useAuth() { return useContext(AuthContext) }
