import React, { createContext, useContext, useState, useEffect } from 'react';
import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { apiFetch, setAuthToken, clearAuthToken } from '../lib/syncBus';

const AuthContext = createContext();

function generateFamilyCode() {
  const num = Math.floor(1000 + Math.random() * 9000);
  return `FAM-${num}`;
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [patientRecord, setPatientRecord] = useState(null);
  const [linkedPatients, setLinkedPatients] = useState([]);
  const [loading, setLoading] = useState(true);

  const loadSupabaseUserData = async (authUser) => {
    if (!authUser) {
      setUser(null);
      setProfile(null);
      setPatientRecord(null);
      setLinkedPatients([]);
      setLoading(false);
      return;
    }

    setUser(authUser);

    try {
      const { data: prof, error: profErr } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', authUser.id)
        .single();

      const resolvedProfile = profErr
        ? { id: authUser.id, role: authUser.user_metadata?.role || 'patient', full_name: authUser.user_metadata?.full_name || authUser.email }
        : prof;
      setProfile(resolvedProfile);

      if (resolvedProfile.role === 'patient') {
        const { data: pData } = await supabase
          .from('patients')
          .select('*')
          .eq('user_id', authUser.id)
          .maybeSingle();

        if (pData) {
          setPatientRecord(pData);
          setLinkedPatients([pData]);
        }
      } else {
        const { data: links } = await supabase
          .from('caregiver_patient_links')
          .select('patient_id, patients(*)')
          .eq('caregiver_id', authUser.id);

        const patientsList = (links || []).map(l => l.patients).filter(Boolean);
        setLinkedPatients(patientsList);

        const savedActiveId = localStorage.getItem('caresync_active_patient_id');
        const matched = patientsList.find(p => p.id === savedActiveId);
        setPatientRecord(matched || patientsList[0] || null);
      }
    } catch (err) {
      console.error('Error loading user profile:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let mounted = true;

    if (isSupabaseConfigured) {
      supabase.auth.getSession().then(({ data: { session } }) => {
        if (mounted) {
          loadSupabaseUserData(session?.user || null);
        }
      });

      const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
        if (mounted) {
          loadSupabaseUserData(session?.user || null);
        }
      });

      return () => {
        mounted = false;
        subscription.unsubscribe();
      };
    } else {
      // Restore session in local/server mode
      const restoreLocal = async () => {
        const savedSession = localStorage.getItem('caresync_session');
        if (savedSession) {
          try {
            const parsed = JSON.parse(savedSession);
            setUser(parsed.user);
            setProfile({
              id: parsed.user.id,
              role: parsed.user.role,
              full_name: parsed.user.fullName
            });

            if (parsed.user.role === 'admin') {
              // Refresh linked patients from server so family additions stay fresh
              try {
                const res = await apiFetch('/api/patients/linked');
                if (res.ok) {
                  const data = await res.json();
                  const pts = data.linkedPatients || parsed.linkedPatients || [];
                  setLinkedPatients(pts);
                  const savedActiveId = localStorage.getItem('caresync_active_patient_id');
                  setPatientRecord(pts.find(p => p.id === savedActiveId) || pts[0] || null);
                } else {
                  setLinkedPatients(parsed.linkedPatients || []);
                  setPatientRecord(parsed.patient || parsed.linkedPatients?.[0] || null);
                }
              } catch (e) {
                setLinkedPatients(parsed.linkedPatients || []);
                setPatientRecord(parsed.patient || parsed.linkedPatients?.[0] || null);
              }
            } else {
              setPatientRecord(parsed.patient);
              setLinkedPatients(parsed.patient ? [parsed.patient] : []);
            }
          } catch (e) {
            localStorage.removeItem('caresync_session');
          }
        }
        if (mounted) setLoading(false);
      };
      restoreLocal();
    }
  }, []);

  /**
   * Caregiver / User Sign In with Email & Password
   */
  const login = async (email, password) => {
    setLoading(true);
    if (!isSupabaseConfigured) {
      try {
        const res = await apiFetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password })
        });
        const data = await res.json();
        if (!res.ok) {
          setLoading(false);
          return { data: null, error: { message: data.error || 'Login failed' } };
        }
        const firstPatient = data.linkedPatients?.[0] || null;
        setAuthToken(data.token);
        setUser(data.user);
        setProfile({ id: data.user.id, role: data.user.role, full_name: data.user.fullName });
        setLinkedPatients(data.linkedPatients || []);
        setPatientRecord(firstPatient);
        if (firstPatient) localStorage.setItem('caresync_active_patient_id', firstPatient.id);
        localStorage.setItem('caresync_session', JSON.stringify({
          user: data.user,
          linkedPatients: data.linkedPatients || [],
          patient: firstPatient
        }));
        setLoading(false);
        return { data: { user: data.user }, error: null };
      } catch (err) {
        setLoading(false);
        return {
          data: null,
          error: { message: 'Cannot reach the CareSync server. Check your internet connection and try again.' }
        };
      }
    }

    const res = await supabase.auth.signInWithPassword({ email, password });
    if (!res.error && res.data?.user) {
      await loadSupabaseUserData(res.data.user);
    } else {
      setLoading(false);
    }
    return res;
  };

  /**
   * Caregiver Sign Up (Creates a new isolated Patient OR joins an existing Patient's Family via Care Code)
   */
  const signup = async ({ email, password, fullName, role = 'admin', mode = 'create', patientName, patientAge, familyCode }) => {
    setLoading(true);
    if (!isSupabaseConfigured) {
      try {
        const res = await apiFetch('/api/auth/signup', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ email, password, fullName, mode, patientName, patientAge, familyCode })
        });
        const data = await res.json();
        if (!res.ok) {
          setLoading(false);
          return { data: null, error: { message: data.error || 'Signup failed' } };
        }
        const firstPatient = data.linkedPatients?.[0] || null;
        setAuthToken(data.token);
        setUser(data.user);
        setProfile({ id: data.user.id, role: 'admin', full_name: data.user.fullName });
        setLinkedPatients(data.linkedPatients || []);
        setPatientRecord(firstPatient);
        if (firstPatient) localStorage.setItem('caresync_active_patient_id', firstPatient.id);
        localStorage.setItem('caresync_session', JSON.stringify({
          user: data.user,
          linkedPatients: data.linkedPatients || [],
          patient: firstPatient
        }));
        setLoading(false);
        return { data: { user: data.user }, error: null };
      } catch (err) {
        setLoading(false);
        return {
          data: null,
          error: { message: 'Cannot reach the CareSync server. Check your internet connection and try again.' }
        };
      }
    }

    const res = await supabase.auth.signUp({
      email,
      password,
      options: { data: { role, full_name: fullName } }
    });

    if (!res.error && res.data?.user) {
      const uid = res.data.user.id;
      try {
        await supabase.from('profiles').upsert({ id: uid, role, full_name: fullName });
        if (role === 'admin') {
          if (mode === 'join' && familyCode) {
            await supabase.rpc('link_caregiver_by_family_code', { target_code: familyCode });
          } else {
            const newCode = (familyCode || '').trim().toUpperCase() || generateFamilyCode();
            const { data: newP } = await supabase
              .from('patients')
              .insert([{ name: patientName || 'New Patient', age: parseInt(patientAge, 10) || 70, family_code: newCode }])
              .select()
              .single();
            if (newP) {
              await supabase.from('caregiver_patient_links').insert([{ caregiver_id: uid, patient_id: newP.id }]);
            }
          }
        }
      } catch (e) {
        console.warn('Supabase signup setup note:', e);
      }
      await loadSupabaseUserData(res.data.user);
    } else {
      setLoading(false);
    }
    return res;
  };

  /**
   * Simple Elder-Friendly Patient Login using just the Family Care Code (e.g. FAM-101)
   */
  const patientLoginByCode = async (familyCode) => {
    setLoading(true);
    if (!isSupabaseConfigured) {
      try {
        const res = await apiFetch('/api/auth/patient-login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ familyCode })
        });
        const data = await res.json();
        if (!res.ok) {
          setLoading(false);
          return { data: null, error: { message: data.error || 'Invalid Care Code' } };
        }
        setAuthToken(data.token);
        setUser(data.user);
        setProfile({ id: data.user.id, role: 'patient', full_name: data.patient.name });
        setPatientRecord(data.patient);
        setLinkedPatients([data.patient]);
        localStorage.setItem('caresync_session', JSON.stringify({
          user: data.user,
          patient: data.patient,
          linkedPatients: [data.patient]
        }));
        setLoading(false);
        return { data: { user: data.user }, error: null };
      } catch (err) {
        setLoading(false);
        return {
          data: null,
          error: { message: 'Cannot reach the CareSync server. Check your internet connection and try again.' }
        };
      }
    }

    // Supabase mode: lookup patient by family code
    try {
      const { data: pts, error } = await supabase.rpc('get_patient_by_family_code', { target_code: familyCode });
      if (error || !pts || pts.length === 0) {
        setLoading(false);
        return { data: null, error: { message: 'Care Code not found.' } };
      }
      const p = pts[0];
      const patUser = { id: 'pat-user-' + p.id, role: 'patient', fullName: p.name };
      setUser(patUser);
      setProfile({ id: patUser.id, role: 'patient', full_name: p.name });
      setPatientRecord(p);
      setLinkedPatients([p]);
      setLoading(false);
      return { data: { user: patUser }, error: null };
    } catch (err) {
      setLoading(false);
      return { data: null, error: err };
    }
  };

  /**
   * Caregiver adds a new patient OR joins another patient via Family Care Code
   */
  const managePatientLink = async ({ action, patientName, patientAge, familyCode }) => {
    if (!user) return { error: { message: 'Not authenticated' } };

    if (!isSupabaseConfigured) {
      const res = await apiFetch('/api/patients/manage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, patientName, patientAge, familyCode })
      });
      const data = await res.json();
      if (!res.ok) return { error: { message: data.error || 'Operation failed' } };

      setLinkedPatients(data.linkedPatients);
      setPatientRecord(data.patient);
      localStorage.setItem('caresync_active_patient_id', data.patient.id);
      localStorage.setItem('caresync_session', JSON.stringify({
        user,
        linkedPatients: data.linkedPatients,
        patient: data.patient
      }));
      return { data: data.patient, error: null };
    }

    try {
      let targetPatient = null;
      if (action === 'join') {
        const { data: pts, error } = await supabase.rpc('link_caregiver_by_family_code', { target_code: familyCode });
        if (error) return { error };
        targetPatient = pts?.[0];
      } else {
        const newCode = (familyCode || '').trim().toUpperCase() || generateFamilyCode();
        const { data: newP, error } = await supabase
          .from('patients')
          .insert([{ name: patientName, age: parseInt(patientAge, 10) || 70, family_code: newCode }])
          .select()
          .single();
        if (error) return { error };
        await supabase.from('caregiver_patient_links').insert([{ caregiver_id: user.id, patient_id: newP.id }]);
        targetPatient = newP;
      }
      await loadSupabaseUserData(user);
      return { data: targetPatient, error: null };
    } catch (err) {
      return { error: err };
    }
  };

  const selectPatient = (patient) => {
    if (!patient) return;
    setPatientRecord(patient);
    localStorage.setItem('caresync_active_patient_id', patient.id);
  };

  const logout = async () => {
    setLoading(true);
    localStorage.removeItem('caresync_session');
    localStorage.removeItem('caresync_active_patient_id');
    clearAuthToken();
    if (isSupabaseConfigured) {
      await supabase.auth.signOut();
    }
    setUser(null);
    setProfile(null);
    setPatientRecord(null);
    setLinkedPatients([]);
    setLoading(false);
  };

  return (
    <AuthContext.Provider value={{
      user,
      profile,
      patientRecord,
      setPatientRecord,
      linkedPatients,
      selectPatient,
      loading,
      login,
      signup,
      patientLoginByCode,
      managePatientLink,
      logout,
      isConfigured: isSupabaseConfigured,
      refreshUserData: () => isSupabaseConfigured ? loadSupabaseUserData(user) : null
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
