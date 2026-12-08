import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY
export const isCloudEnabled = Boolean(url && anonKey)
export const supabase = isCloudEnabled ? createClient(url, anonKey) : null

export async function ensureCloudSession() {
  if (!supabase) return null
  const { data: { session } } = await supabase.auth.getSession()
  if (session) return session.user
  const { data, error } = await supabase.auth.signInAnonymously()
  if (error) throw error
  return data.user
}

export async function loadCloudTrips() {
  if (!supabase) return []
  await ensureCloudSession()
  const { data, error } = await supabase.from('trips').select('id, invite_code, data, updated_at').order('updated_at', { ascending: false })
  if (error) throw error
  return (data || []).map(row => ({ ...row.data, id: row.id, inviteCode: row.invite_code, updatedAt: row.updated_at, cloud: true }))
}

export async function createCloudTrip(trip) {
  if (!supabase) return trip
  const user = await ensureCloudSession()
  const { data, error } = await supabase.from('trips').insert({
    id: trip.id, owner_id: user.id, invite_code: trip.inviteCode, data: trip,
  }).select('id').single()
  if (error) throw error
  const { error: memberError } = await supabase.from('trip_members').insert({ trip_id: data.id, user_id: user.id, display_name: trip.members[0].name, role: 'admin' })
  if (memberError) throw memberError
  return trip
}

export async function joinCloudTrip(code, displayName) {
  if (!supabase) throw new Error('Cloud sync is not configured.')
  const user = await ensureCloudSession()
  const { data, error } = await supabase.rpc('join_trip_by_code', { p_code: code.trim().toUpperCase(), p_display_name: displayName.trim() })
  if (error) throw error
  const row = Array.isArray(data) ? data[0] : data
  if (!row) throw new Error('That invite code was not found.')
  const trip = { ...row.data, id: row.id, inviteCode: row.invite_code, cloud: true }
  const newMember = { id: user.id, name: displayName.trim(), role: 'member', joinedAt: new Date().toISOString(), leftAt: null }
  if (!trip.members.some(member => member.id === user.id)) trip.members.push(newMember)
  await saveCloudTrip(trip)
  return trip
}

export async function saveCloudTrip(trip) {
  if (!supabase) return
  const { error } = await supabase.from('trips').update({ data: trip, updated_at: new Date().toISOString() }).eq('id', trip.id)
  if (error) throw error
}

export async function refreshCloudTrip(id) {
  if (!supabase) return null
  const { data, error } = await supabase.from('trips').select('id, invite_code, data, updated_at').eq('id', id).single()
  if (error) throw error
  return { ...data.data, id: data.id, inviteCode: data.invite_code, updatedAt: data.updated_at, cloud: true }
}
