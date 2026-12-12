import React, { useState } from 'react';
import { Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { Heart, Shield, User, AlertCircle, CheckCircle2, Users, KeyRound } from 'lucide-react';

export default function Login() {
  const { user, profile, login, signup, patientLoginByCode, isConfigured } = useAuth();

  // Top-level portal toggle: 'admin' (Caregiver) vs 'patient' (Elder)
  const [portalTab, setPortalTab] = useState('admin');
  const [isSignUp, setIsSignUp] = useState(false);

  // Caregiver Auth Fields
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [familyMode, setFamilyMode] = useState('create'); // 'create' new patient | 'join' existing family code
  const [patientName, setPatientName] = useState('');
  const [patientAge, setPatientAge] = useState('72');
  const [familyCode, setFamilyCode] = useState('');

  // Patient Quick-Login Field
  const [patientCareCode, setPatientCareCode] = useState('');

  const [errorMsg, setErrorMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);

  if (user && profile) {
    return <Navigate to={profile.role === 'admin' ? '/admin' : '/user'} replace />;
  }

  const handleCaregiverSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);

    try {
      if (isSignUp) {
        const { error } = await signup({
          email,
          password,
          fullName,
          role: 'admin',
          mode: familyMode,
          patientName,
          patientAge,
          familyCode
        });
        if (error) throw error;
      } else {
        const { error } = await login(email, password);
        if (error) throw error;
      }
    } catch (err) {
      setErrorMsg(err.message || 'Authentication failed. Please verify your credentials.');
    } finally {
      setSubmitting(false);
    }
  };

  const handlePatientCodeSubmit = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setSubmitting(true);

    try {
      const { error } = await patientLoginByCode(patientCareCode);
      if (error) throw error;
    } catch (err) {
      setErrorMsg(err.message || 'Invalid Family Care Code.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#DCE7E4] flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-white rounded-3xl shadow-2xl overflow-hidden border border-gray-200">
        
        {/* Header Hero */}
        <div className="bg-gradient-to-b from-[#0E7C74] to-[#0A5B55] p-7 text-white text-center relative">
          <div className="w-14 h-14 mx-auto mb-2.5 bg-white/20 backdrop-blur rounded-2xl flex items-center justify-center shadow-inner">
            <Heart className="w-7 h-7 text-white fill-white/80" />
          </div>
          <h1 className="font-serif text-3xl font-bold tracking-tight">CareSync</h1>
          <p className="text-teal-50 text-xs mt-1">Family-Isolated Smart Cognitive Monitoring</p>
          <div className="mt-2.5 inline-flex items-center gap-1.5 px-3 py-1 bg-white/10 rounded-full text-[11px] text-teal-100">
            {isConfigured ? (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-green-300" />
                <span>Supabase Cloud Connected</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="w-3.5 h-3.5 text-emerald-300" />
                <span>Multi-Family Live Server Ready</span>
              </>
            )}
          </div>
        </div>

        {/* Role Selector Tabs: Caregiver vs Patient */}
        <div className="grid grid-cols-2 border-b border-gray-200 bg-gray-50">
          <button
            type="button"
            onClick={() => { setPortalTab('admin'); setErrorMsg(''); }}
            className={`py-3.5 px-4 text-sm font-bold flex items-center justify-center gap-2 transition border-b-2 ${
              portalTab === 'admin'
                ? 'border-[#0E7C74] text-[#0E7C74] bg-white'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <Shield className="w-4 h-4" />
            <span>Caregiver Login</span>
          </button>
          <button
            type="button"
            onClick={() => { setPortalTab('patient'); setErrorMsg(''); }}
            className={`py-3.5 px-4 text-sm font-bold flex items-center justify-center gap-2 transition border-b-2 ${
              portalTab === 'patient'
                ? 'border-[#0E7C74] text-[#0E7C74] bg-white'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            <User className="w-4 h-4" />
            <span>Patient Login</span>
          </button>
        </div>

        {/* Form Container */}
        <div className="p-6 sm:p-7 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-xs font-semibold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {/* ==================== CAREGIVER PORTAL ==================== */}
          {portalTab === 'admin' ? (
            <>
              <form onSubmit={handleCaregiverSubmit} className="space-y-3.5">
                {isSignUp && (
                  <div>
                    <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Your Name (Caregiver)</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="e.g. Mahika Desai (Daughter)"
                      className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0E7C74]"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Caregiver Email</label>
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@caresync.org"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0E7C74]"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1">Password</label>
                  <input
                    type="password"
                    required
                    minLength={6}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-gray-300 text-sm focus:outline-none focus:ring-2 focus:ring-[#0E7C74]"
                  />
                </div>

                {/* Family / Patient Assignment on Signup */}
                {isSignUp && (
                  <div className="p-3.5 rounded-2xl bg-teal-50/70 border border-teal-200 space-y-3">
                    <div className="flex items-center gap-2 text-xs font-bold text-[#0E7C74] uppercase">
                      <Users className="w-4 h-4" />
                      <span>Patient & Family Setup</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setFamilyMode('create')}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition ${
                          familyMode === 'create'
                            ? 'bg-[#0E7C74] text-white border-[#0E7C74]'
                            : 'bg-white text-gray-700 border-gray-300'
                        }`}
                      >
                        New Patient
                      </button>
                      <button
                        type="button"
                        onClick={() => setFamilyMode('join')}
                        className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition ${
                          familyMode === 'join'
                            ? 'bg-[#0E7C74] text-white border-[#0E7C74]'
                            : 'bg-white text-gray-700 border-gray-300'
                        }`}
                      >
                        Join Family Code
                      </button>
                    </div>

                    {familyMode === 'create' ? (
                      <div className="grid grid-cols-3 gap-2">
                        <div className="col-span-2">
                          <label className="block text-[11px] font-bold text-gray-600 mb-1">Patient Name</label>
                          <input
                            type="text"
                            required
                            value={patientName}
                            onChange={(e) => setPatientName(e.target.value)}
                            placeholder="e.g. Rajesh Desai"
                            className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs bg-white"
                          />
                        </div>
                        <div>
                          <label className="block text-[11px] font-bold text-gray-600 mb-1">Age</label>
                          <input
                            type="number"
                            required
                            min="1"
                            max="120"
                            value={patientAge}
                            onChange={(e) => setPatientAge(e.target.value)}
                            className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs bg-white"
                          />
                        </div>
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[11px] font-bold text-gray-600 mb-1">
                          Enter Family Care Code (shared by family member)
                        </label>
                        <input
                          type="text"
                          required
                          value={familyCode}
                          onChange={(e) => setFamilyCode(e.target.value.toUpperCase())}
                          placeholder="e.g. FAM-101"
                          className="w-full px-3 py-2 rounded-lg border border-gray-300 text-xs uppercase font-bold tracking-wider bg-white"
                        />
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3 px-4 rounded-xl bg-[#0E7C74] hover:bg-[#0A5B55] text-white font-bold text-sm shadow-lg transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {submitting ? 'Signing in...' : isSignUp ? 'Create Caregiver Account' : 'Sign In as Caregiver'}
                </button>
              </form>

              <div className="text-center">
                <button
                  type="button"
                  onClick={() => { setIsSignUp(!isSignUp); setErrorMsg(''); }}
                  className="text-xs font-semibold text-[#0E7C74] hover:underline"
                >
                  {isSignUp ? 'Already have a Caregiver account? Sign In' : 'New Caregiver or Family Member? Sign Up'}
                </button>
              </div>

              {/* Quick Demo Autofill for Caregivers */}
              {!isSignUp && (
                <div className="pt-3 border-t border-gray-200 space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 text-center">
                    Demo Family Accounts (Isolated Data)
                  </p>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() => { setEmail('caregiver@caresync.org'); setPassword('caregiver123'); setErrorMsg(''); }}
                      className="py-2 px-2 text-[11px] font-bold bg-teal-50 hover:bg-teal-100 text-[#0E7C74] rounded-lg transition"
                    >
                      Fam 1 (Daughter)
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEmail('son@caresync.org'); setPassword('caregiver123'); setErrorMsg(''); }}
                      className="py-2 px-2 text-[11px] font-bold bg-teal-50 hover:bg-teal-100 text-[#0E7C74] rounded-lg transition"
                    >
                      Fam 1 (Son)
                    </button>
                    <button
                      type="button"
                      onClick={() => { setEmail('caregiver2@caresync.org'); setPassword('caregiver123'); setErrorMsg(''); }}
                      className="py-2 px-2 text-[11px] font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-lg transition"
                    >
                      Fam 2 (Client 2)
                    </button>
                  </div>
                </div>
              )}
            </>
          ) : (
            /* ==================== SIMPLE PATIENT LOGIN ==================== */
            <div className="space-y-4">
              <div className="p-3.5 rounded-2xl bg-teal-50 border border-teal-200 text-xs text-teal-900">
                <strong>Simple Elder Login:</strong> Enter the <strong>Family Care Code</strong> provided by your caregiver. No password needed!
              </div>

              <form onSubmit={handlePatientCodeSubmit} className="space-y-4">
                <div>
                  <label className="block text-xs font-bold text-gray-700 uppercase mb-1.5 flex items-center gap-1.5">
                    <KeyRound className="w-4 h-4 text-[#0E7C74]" />
                    <span>Family Care Code</span>
                  </label>
                  <input
                    type="text"
                    required
                    value={patientCareCode}
                    onChange={(e) => setPatientCareCode(e.target.value.toUpperCase())}
                    placeholder="e.g. FAM-101"
                    className="w-full px-4 py-4 rounded-2xl border-2 border-gray-300 text-center text-2xl font-extrabold tracking-widest uppercase focus:outline-none focus:border-[#0E7C74]"
                  />
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-4 px-4 rounded-2xl bg-[#0E7C74] hover:bg-[#0A5B55] text-white font-bold text-lg shadow-lg transition-all active:scale-[0.98] disabled:opacity-50"
                >
                  {submitting ? 'Connecting...' : 'Open My Care Portal'}
                </button>
              </form>

              <div className="pt-3 border-t border-gray-200 space-y-2">
                <p className="text-[11px] font-bold uppercase tracking-wider text-gray-400 text-center">
                  Quick Tap Patient Codes
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => { setPatientCareCode('FAM-101'); setErrorMsg(''); }}
                    className="py-2.5 px-3 text-xs font-bold bg-teal-50 hover:bg-teal-100 text-[#0E7C74] rounded-xl transition"
                  >
                    Patient 1 (FAM-101)
                  </button>
                  <button
                    type="button"
                    onClick={() => { setPatientCareCode('FAM-202'); setErrorMsg(''); }}
                    className="py-2.5 px-3 text-xs font-bold bg-amber-50 hover:bg-amber-100 text-amber-800 rounded-xl transition"
                  >
                    Patient 2 (FAM-202)
                  </button>
                </div>
              </div>
            </div>
          )}

        </div>
      </div>
    </div>
  );
}
