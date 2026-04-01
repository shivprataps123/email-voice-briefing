import React, { useState, useEffect } from 'react'
import { Play, Pause, SkipForward, SkipBack, Settings, RefreshCw, Volume2 } from 'lucide-react'

function Popup() {
  const [isPlaying, setIsPlaying] = useState(false)
  const [emailCount, setEmailCount] = useState(0)
  const [emails, setEmails] = useState([])
  const [currentIndex, setCurrentIndex] = useState(0)
  const [isAuthenticated, setIsAuthenticated] = useState(false)
  const [isLoading, setIsLoading] = useState(false)
  const [playbackRate, setPlaybackRate] = useState(1.0)
  const [showSettings, setShowSettings] = useState(false)

  // Speech synthesis
  const [synth] = useState(() => window.speechSynthesis)
  const [utterance, setUtterance] = useState(null)

  useEffect(() => {
    // Load initial data from Chrome storage
    chrome.storage.local.get(['emailCount', 'emails', 'isAuthenticated', 'playbackRate'], (result) => {
      setEmailCount(result.emailCount || 0)
      setEmails(result.emails || [])
      setIsAuthenticated(result.isAuthenticated || false)
      setPlaybackRate(result.playbackRate || 1.0)
    })

    // Cleanup speech on unmount
    return () => {
      if (synth.speaking) {
        synth.cancel()
      }
    }
  }, [])

  const handleAuth = () => {
    setIsLoading(true)
    chrome.runtime.sendMessage({ action: 'authenticate' }, (response) => {
      setIsLoading(false)
      if (response.success) {
        setIsAuthenticated(true)
        chrome.storage.local.set({ isAuthenticated: true })
        handleFetchEmails()
      } else {
        alert('Authentication failed: ' + response.error)
      }
    })
  }

  const handleFetchEmails = () => {
    setIsLoading(true)
    chrome.runtime.sendMessage({ action: 'fetchEmails' }, (response) => {
      setIsLoading(false)
      if (chrome.runtime.lastError) {
        alert('Error: ' + chrome.runtime.lastError.message)
        return
      }
      
      if (response && response.success) {
        chrome.storage.local.get(['emailCount', 'emails'], (result) => {
          setEmailCount(result.emailCount || 0)
          setEmails(result.emails || [])
          setCurrentIndex(0)
        })
      } else {
        alert('Failed to fetch emails: ' + (response?.error || 'Unknown error'))
      }
    })
  }

  const speakEmail = (email) => {
    if (synth.speaking) {
      synth.cancel()
    }

    const text = `Email from ${email.from}. Subject: ${email.subject}. ${email.snippet}`
    const newUtterance = new SpeechSynthesisUtterance(text)
    newUtterance.rate = playbackRate
    
    newUtterance.onend = () => {
      setIsPlaying(false)
      // Auto-play next email
      if (currentIndex < emails.length - 1) {
        setCurrentIndex(prev => prev + 1)
      }
    }

    newUtterance.onerror = (e) => {
      console.error('Speech error:', e)
      setIsPlaying(false)
    }

    setUtterance(newUtterance)
    synth.speak(newUtterance)
    setIsPlaying(true)
  }

  const handlePlayPause = () => {
    if (!emails || emails.length === 0) {
      alert('No emails to play')
      return
    }

    if (isPlaying) {
      synth.pause()
      setIsPlaying(false)
    } else {
      if (synth.paused) {
        synth.resume()
        setIsPlaying(true)
      } else {
        speakEmail(emails[currentIndex])
      }
    }
  }

  const handleSkipForward = () => {
    if (currentIndex < emails.length - 1) {
      synth.cancel()
      setCurrentIndex(prev => prev + 1)
      setIsPlaying(false)
    }
  }

  const handleSkipBack = () => {
    if (currentIndex > 0) {
      synth.cancel()
      setCurrentIndex(prev => prev - 1)
      setIsPlaying(false)
    }
  }

  const handleSpeedChange = (speed) => {
    setPlaybackRate(speed)
    chrome.storage.local.set({ playbackRate: speed })
    
    if (isPlaying && utterance) {
      // Restart current email with new speed
      synth.cancel()
      speakEmail(emails[currentIndex])
    }
  }

  const handleLogout = () => {
    chrome.runtime.sendMessage({ action: 'clearAuth' }, () => {
      setIsAuthenticated(false)
      setEmails([])
      setEmailCount(0)
      setCurrentIndex(0)
      chrome.storage.local.clear()
    })
  }

  // Auto-play next email when index changes
  useEffect(() => {
    if (isPlaying && emails[currentIndex]) {
      speakEmail(emails[currentIndex])
    }
  }, [currentIndex])

  if (!isAuthenticated) {
    return (
      <div className="w-[400px] min-h-[500px] bg-gradient-to-br from-blue-50 to-indigo-100 flex items-center justify-center">
        <div className="text-center p-8">
          <div className="bg-white rounded-full w-24 h-24 flex items-center justify-center mx-auto mb-6 shadow-lg">
            <Volume2 size={48} className="text-blue-600" />
          </div>
          <h2 className="text-2xl font-bold text-gray-800 mb-2">Welcome!</h2>
          <p className="text-gray-600 mb-8">Connect your Gmail to start listening to your emails</p>
          <button
            onClick={handleAuth}
            disabled={isLoading}
            className="bg-blue-600 hover:bg-blue-700 text-white font-semibold py-3 px-8 rounded-lg transition-colors shadow-lg disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {isLoading ? 'Connecting...' : 'Connect Gmail'}
          </button>
        </div>
      </div>
    )
  }

  if (showSettings) {
    return (
      <div className="w-[400px] min-h-[500px] bg-gray-50">
        <div className="bg-blue-600 text-white p-4 flex items-center justify-between">
          <h1 className="text-xl font-bold">Settings</h1>
          <button
            onClick={() => setShowSettings(false)}
            className="text-white hover:text-gray-200"
          >
            ✕
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Playback Speed */}
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-3">
              Playback Speed: {playbackRate}x
            </label>
            <div className="flex gap-2">
              {[0.5, 0.75, 1.0, 1.25, 1.5, 2.0].map(speed => (
                <button
                  key={speed}
                  onClick={() => handleSpeedChange(speed)}
                  className={`flex-1 py-2 px-3 rounded ${
                    playbackRate === speed
                      ? 'bg-blue-600 text-white'
                      : 'bg-gray-200 text-gray-700 hover:bg-gray-300'
                  } transition-colors text-sm font-medium`}
                >
                  {speed}x
                </button>
              ))}
            </div>
          </div>

          {/* Account */}
          <div className="border-t pt-6">
            <h3 className="text-sm font-medium text-gray-700 mb-3">Account</h3>
            <button
              onClick={handleLogout}
              className="w-full bg-red-100 hover:bg-red-200 text-red-700 font-medium py-2 px-4 rounded transition-colors"
            >
              Disconnect Gmail
            </button>
          </div>

          {/* Info */}
          <div className="border-t pt-6">
            <h3 className="text-sm font-medium text-gray-700 mb-2">About</h3>
            <p className="text-sm text-gray-600">
              Email Voice Briefing v1.0
            </p>
            <p className="text-xs text-gray-500 mt-2">
              Listen to your emails hands-free
            </p>
          </div>
        </div>
      </div>
    )
  }

  const currentEmail = emails[currentIndex]

  return (
    <div className="w-[400px] min-h-[500px] bg-gray-50">
      {/* Header */}
      <div className="bg-gradient-to-r from-blue-600 to-indigo-600 text-white p-4">
        <div className="flex items-center justify-between mb-2">
          <h1 className="text-xl font-bold">Email Voice Briefing</h1>
          <button
            onClick={() => setShowSettings(true)}
            className="text-white hover:text-gray-200 transition-colors"
          >
            <Settings size={20} />
          </button>
        </div>
        <div className="flex items-center justify-between">
          <p className="text-sm text-blue-100">{emailCount} unread emails</p>
          <button
            onClick={handleFetchEmails}
            disabled={isLoading}
            className="text-white hover:text-gray-200 transition-colors disabled:opacity-50"
            title="Refresh emails"
          >
            <RefreshCw size={18} className={isLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="p-4">
        {currentEmail ? (
          <>
            {/* Current Email Display */}
            <div className="bg-white rounded-lg shadow-md p-4 mb-4">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-semibold text-blue-600 bg-blue-50 px-2 py-1 rounded">
                  {currentIndex + 1} of {emails.length}
                </span>
                <span className="text-xs text-gray-500">
                  {playbackRate}x speed
                </span>
              </div>
              <p className="text-sm text-gray-600 mb-2">
                <span className="font-semibold">From:</span> {currentEmail.from}
              </p>
              <p className="font-semibold text-gray-800 mb-2">{currentEmail.subject}</p>
              <p className="text-sm text-gray-600 line-clamp-3">{currentEmail.snippet}</p>
            </div>

            {/* Audio Controls */}
            <div className="bg-white rounded-lg shadow-md p-6 mb-4">
              <div className="flex items-center justify-center gap-4">
                <button
                  onClick={handleSkipBack}
                  disabled={currentIndex === 0}
                  className="bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-full p-3 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <SkipBack size={24} />
                </button>

                <button
                  onClick={handlePlayPause}
                  className="bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-full p-5 shadow-lg transition-all transform hover:scale-105"
                >
                  {isPlaying ? <Pause size={32} /> : <Play size={32} className="ml-1" />}
                </button>

                <button
                  onClick={handleSkipForward}
                  disabled={currentIndex === emails.length - 1}
                  className="bg-gray-200 hover:bg-gray-300 text-gray-700 rounded-full p-3 transition-colors disabled:opacity-30 disabled:cursor-not-allowed"
                >
                  <SkipForward size={24} />
                </button>
              </div>

              {/* Progress Indicator */}
              <div className="mt-6">
                <div className="flex justify-between text-xs text-gray-500 mb-2">
                  <span>Email {currentIndex + 1}</span>
                  <span>{emails.length} total</span>
                </div>
                <div className="w-full bg-gray-200 rounded-full h-2">
                  <div
                    className="bg-gradient-to-r from-blue-600 to-indigo-600 h-2 rounded-full transition-all duration-300"
                    style={{ width: `${((currentIndex + 1) / emails.length) * 100}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Email List */}
            <div className="bg-white rounded-lg shadow-md p-4">
              <h3 className="text-sm font-semibold text-gray-700 mb-3">Up Next</h3>
              <div className="space-y-2 max-h-[200px] overflow-y-auto">
                {emails.slice(currentIndex + 1, currentIndex + 4).map((email, idx) => (
                  <div
                    key={email.id}
                    className="p-2 bg-gray-50 rounded hover:bg-gray-100 transition-colors cursor-pointer"
                    onClick={() => {
                      synth.cancel()
                      setCurrentIndex(currentIndex + idx + 1)
                      setIsPlaying(false)
                    }}
                  >
                    <p className="text-xs font-semibold text-gray-700 truncate">
                      {email.subject}
                    </p>
                    <p className="text-xs text-gray-500 truncate">{email.from}</p>
                  </div>
                ))}
                {emails.length - currentIndex - 1 > 3 && (
                  <p className="text-xs text-gray-500 text-center py-2">
                    + {emails.length - currentIndex - 4} more emails
                  </p>
                )}
              </div>
            </div>
          </>
        ) : (
          <div className="bg-white rounded-lg shadow-md p-8 text-center">
            <Volume2 size={48} className="text-gray-400 mx-auto mb-4" />
            <p className="text-gray-600 mb-4">No unread emails</p>
            <button
              onClick={handleFetchEmails}
              disabled={isLoading}
              className="bg-blue-600 hover:bg-blue-700 text-white font-medium py-2 px-6 rounded-lg transition-colors disabled:opacity-50"
            >
              {isLoading ? 'Loading...' : 'Check for Emails'}
            </button>
          </div>
        )}
      </div>
    </div>
  )
}

export default Popup
