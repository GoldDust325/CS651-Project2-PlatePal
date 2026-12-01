import { useEffect, useRef, useState } from 'react';
import Navbar from './components/Navbar';
import Footer from './components/Footer';
import MealPicker from './components/MealPicker';
import CompanionSelector from './components/CompanionSelector';
import AudioRecorder from './components/AudioRecorder';
import MealResults from './components/MealResults';
import MealHistory from './components/MealHistory';
import AppIcon from './components/AppIcon';
import { photoError } from './lib/mediaFiles';
import { analyzeMeal } from './lib/mealAnalysis';
import { mealsApi } from './lib/meals';
import { goalsApi } from './lib/goals';
import { buildSourceMetadata, prepareMealForSave } from './lib/mealHistory';
import { useAuth } from './AuthProvider';
import { trackAnalyticsEvent } from './lib/firebase';
import { initializeUserProfile, updateCompanionPreference } from './lib/auth';
import '../css/app.css';

export default function App() {
  const { user, loading: sessionLoading } = useAuth();
  const [mealImage, setMealImage] = useState(null);
  const [mealAudio, setMealAudio] = useState(null);
  const [companion, setCompanion] = useState('Casual');
  const [preferenceError, setPreferenceError] = useState('');
  const [preferenceBusy, setPreferenceBusy] = useState(true);
  const preferenceRequest = useRef(null);
  const [analysis, setAnalysis] = useState(null);
  const [imageError, setImageError] = useState('');
  const [analysisError, setAnalysisError] = useState('');
  const [loading, setLoading] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [isPhotoBusy, setIsPhotoBusy] = useState(false);
  const [photoResetKey, setPhotoResetKey] = useState(0);
  const [audioResetKey, setAudioResetKey] = useState(0);
  const [saveStatus, setSaveStatus] = useState({ state: 'idle', error: '' });
  const activeRequest = useRef(null);
  const activeSave = useRef(null);
  const previousUser = useRef(user?.uid);
  // BE-06: Restore the authenticated user's saved companion preference.
useEffect(() => {
  if (sessionLoading) return;

  let active = true;

  preferenceRequest.current?.abort();
  preferenceRequest.current = null;

  setCompanion('Casual');
  setPreferenceError('');
  setPreferenceBusy(true);

  if (!user?.uid) {
    setPreferenceBusy(false);
    return;
  }

  initializeUserProfile()
    .then(profile => {
      if (!active) return;

      const styles = {
        casual: 'Casual',
        strict: 'Strict',
        athlete: 'Athlete',
      };

      setCompanion(styles[profile.companionStyle] || 'Casual');
    })
    .catch(error => {
      if (active) setPreferenceError(error.message);
    })
    .finally(() => {
      if (active) setPreferenceBusy(false);
    });

  return () => {
    active = false;
    preferenceRequest.current?.abort();
    preferenceRequest.current = null;
  };
}, [user?.uid, sessionLoading]);

  useEffect(() => () => { if (mealImage) URL.revokeObjectURL(mealImage.url); }, [mealImage]);
  useEffect(() => () => { if (mealAudio) URL.revokeObjectURL(mealAudio.url); }, [mealAudio]);
  useEffect(() => () => { activeRequest.current?.abort(); activeSave.current?.abort(); }, []);
  useEffect(() => {
    if (sessionLoading) return;
    if (previousUser.current && previousUser.current !== user?.uid) resetMeal();
    previousUser.current = user?.uid;
  }, [user?.uid, sessionLoading]);

  function clearAnalysis() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    activeSave.current?.abort();
    activeSave.current = null;
    setLoading(false);
    setAnalysis(null);
    setAnalysisError('');
    setSaveStatus({ state: 'idle', error: '' });
  }

  async function saveMeal() {
    if (!analysis || activeSave.current || saveStatus.state === 'saved') return;
    const request = new AbortController();
    activeSave.current = request;
    setSaveStatus({ state: 'saving', error: '' });
    try {
      const body = prepareMealForSave(analysis, buildSourceMetadata({
        photo: mealImage?.file,
        photoSource: mealImage?.googlePhotoId ? 'google_photos' : 'local',
        audio: mealAudio?.file,
        audioDuration: mealAudio?.duration,
      }));
      await mealsApi.save(body, { signal: request.signal });

      trackAnalyticsEvent('meal_saved', {
        photo_source: mealImage?.googlePhotoId ? 'google_photos' : 'local',
        has_audio: !!mealAudio,
        companion_style: companion.toLowerCase()
      });
      // The meal is saved; now apply the planner's goals the user just reviewed.
      let goals;
      if (body.analysis.planUpdate) {
        try {
          await goalsApi.applyPlan(body.analysis.planUpdate, { signal: request.signal });
          goals = 'updated';
        } catch (error) {
          if (error.name === 'AbortError') throw error;
          goals = 'failed';
        }
      }
      if (activeSave.current === request) setSaveStatus({ state: 'saved', error: '', goals });
    } catch (error) {
      if (activeSave.current === request && error.name !== 'AbortError') {
        setSaveStatus({ state: 'idle', error: error.message || 'This meal could not be saved. Please try again.' });
      }
    } finally {
      if (activeSave.current === request) activeSave.current = null;
    }
  }

  function selectPhoto(file, details = {}) {
    const validationError = photoError(file);
    setImageError(validationError);
    if (validationError) return;
    clearAnalysis();
    setMealImage({ file, url: URL.createObjectURL(file), name: file.name, googlePhotoId: details.googlePhotoId });
  }

  function removePhoto() {
    clearAnalysis();
    setMealImage(null);
    setImageError('');
  }

  function selectAudio(file, details = {}) {
    clearAnalysis();
    setMealAudio(file ? { file, url: URL.createObjectURL(file), name: file.name, ...details } : null);
  }

  // BE-06: Persist companion changes through the authenticated API.
async function changeCompanion(value) {
  if (value === companion || preferenceBusy
      || preferenceRequest.current || !user?.uid) return;

  const request = new AbortController();
  preferenceRequest.current = request;

  setPreferenceBusy(true);
  setPreferenceError('');

  try {
    await updateCompanionPreference(value, {
      signal: AbortSignal.any([
        request.signal,
        AbortSignal.timeout(10000),
      ]),
    });

    
    if (preferenceRequest.current === request) {
      clearAnalysis();
      setCompanion(value);

      trackAnalyticsEvent('companion_changed', {
        companion_style: value.toLowerCase()
      });
    }

  } catch (error) {
    if (preferenceRequest.current === request
        && error.name !== 'AbortError') {
      setPreferenceError(error.message);
    }
  } finally {
    if (preferenceRequest.current === request) {
      preferenceRequest.current = null;
      setPreferenceBusy(false);
    }
  }
}

  function resetMeal() {
    clearAnalysis();
    setMealImage(null);
    setMealAudio(null);
    setImageError('');
    setPhotoResetKey(value => value + 1);
    setAudioResetKey(value => value + 1);
  }

  async function submitMeal() {
   if (!mealImage || isRecording || isPhotoBusy || loading) return;
    const request = new AbortController();
    activeRequest.current = request;
    setLoading(true);
    setAnalysisError('');

    trackAnalyticsEvent('meal_analysis_started', {
      photo_source: mealImage?.googlePhotoId ? 'google_photos' : 'local',
      has_audio: !!mealAudio,
      companion_style: companion.toLowerCase()
    });

    try {
      const result = await analyzeMeal({
        photo: mealImage?.file,
        photoSource: mealImage?.googlePhotoId ? 'google_photos' : 'local',
        audio: mealAudio?.file,
        audioDuration: mealAudio?.duration,
        companion,
        signal: request.signal,
      });
      
    if (activeRequest.current === request) {
      setAnalysis(result);

      trackAnalyticsEvent('meal_analysis_completed', {
        photo_source: mealImage?.googlePhotoId ? 'google_photos' : 'local',
        has_audio: !!mealAudio,
        companion_style: companion.toLowerCase()
      });
    }

    } catch (error) {
      if (activeRequest.current === request && error.name !== 'AbortError') {
        setAnalysisError(error.message || 'We could not analyze this meal. Please try again.');
        trackAnalyticsEvent('meal_analysis_failed', {
          photo_source: mealImage?.googlePhotoId ? 'google_photos' : 'local',
          has_audio: !!mealAudio,
          companion_style: companion.toLowerCase()
        });

      }
    } finally {
      if (activeRequest.current === request) {
        setLoading(false);
        activeRequest.current = null;
      }
    }
  }

  return (
    <>
      <Navbar currentPage="App" />
      <main id="main-content" className="page-content container meal-workspace">
        <header className="workspace-intro mb-4">
          <div className="workspace-intro-copy">
            <p className="eyebrow">Your companion at the table</p>
            <h1>What's on your plate?</h1>
            <p className="lead mt-3">
              Bring your meal to the table. Add a photo of your food, and optionally describe it with your voice. Let your pal get to know your plate!
            </p>
          </div>
          <div className="workspace-controls">
            <CompanionSelector value={companion} onChange={changeCompanion} />
            {preferenceBusy && (
  <p role="status">Loading or saving preference...</p>
)}
{preferenceError && (
  <p className="media-error" role="alert">{preferenceError}</p>
)}
            <MealHistory key={user?.uid || 'signed-out'} />
          </div>
        </header>

        <div className="meal-layout">
          <section className="workspace-panel" aria-labelledby="meal-picker-heading">
            <MealPicker image={mealImage} onSelectPhoto={selectPhoto} onRemovePhoto={removePhoto}
              onBusyChange={setIsPhotoBusy} resetKey={photoResetKey}
              error={imageError} onImageError={() => { removePhoto(); setImageError('We could not open that photo. Try a JPG, PNG, or WEBP image.'); }} />
            <AudioRecorder audio={mealAudio} onChange={selectAudio} onRecordingChange={setIsRecording} resetKey={audioResetKey} />
            <div className="meal-submit-actions">
              <button className="btn btn-primary analyze-meal-button" type="button"
                disabled={!mealImage || isRecording || isPhotoBusy || loading} onClick={submitMeal}>
                <AppIcon name="sparkle" />{loading ? 'Analyzing meal…' : 'Analyze meal'}
              </button>
              {(mealImage || mealAudio) && <button className="meal-start-over" type="button"
                disabled={isRecording || loading} onClick={resetMeal}>Start over</button>}
            </div>
            {analysisError && <p className="media-error" role="alert">{analysisError}</p>}
          </section>
          <section className="workspace-panel meal-results-panel" aria-labelledby="results-heading">
            <MealResults analysis={analysis} loading={loading} companion={companion}
              hasPhoto={!!mealImage} hasAudio={!!mealAudio}
              onSave={saveMeal} saveStatus={saveStatus} />
          </section>
        </div>
      </main>
      <Footer />
    </>
  );
}
