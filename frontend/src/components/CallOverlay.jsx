import { useEffect, useRef, useState } from 'react'
import {
  Mic,
  MicOff,
  Phone,
  PhoneOff,
  Volume2,
  VolumeX,
  Video,
  VideoOff,
} from 'lucide-react'
import { useCallStore } from '../store/useCallStore'
import { useAuthStore } from '../store/useAuthStore'
import { dismissDesktopNotification, showDesktopNotification } from '../lib/desktopNotifications'
import { startCallRingtone, stopCallRingtone } from '../lib/notificationSounds'

const formatDuration = (milliseconds) => {
  const totalSeconds = Math.floor(milliseconds / 1000)
  const minutes = Math.floor(totalSeconds / 60).toString().padStart(2, '0')
  const seconds = (totalSeconds % 60).toString().padStart(2, '0')
  return `${minutes}:${seconds}`
}

const CallOverlay = () => {
  const call = useCallStore((state) => state.call)
  const localStream = useCallStore((state) => state.localStream)
  const remoteStream = useCallStore((state) => state.remoteStream)
  const isMuted = useCallStore((state) => state.isMuted)
  const isCameraOff = useCallStore((state) => state.isCameraOff)
  const startCallSignaling = useCallStore((state) => state.startCallSignaling)
  const acceptCall = useCallStore((state) => state.acceptCall)
  const rejectCall = useCallStore((state) => state.rejectCall)
  const endCall = useCallStore((state) => state.endCall)
  const toggleMute = useCallStore((state) => state.toggleMute)
  const toggleCamera = useCallStore((state) => state.toggleCamera)
  const localVideoRef = useRef(null)
  const remoteVideoRef = useRef(null)
  const remoteAudioRef = useRef(null)
  const [now, setNow] = useState(0)
  const [playbackBlocked, setPlaybackBlocked] = useState(false)
  const [speakerSetting, setSpeakerSetting] = useState({ callId: null, muted: false })
  const speakerKey = call?.callId || call?.sessionId
  const speakerMuted = speakerSetting.callId === speakerKey && speakerSetting.muted
  const [isDocumentFocused, setIsDocumentFocused] = useState(
    () => document.visibilityState === 'visible' && document.hasFocus()
  )
  const authSocket = useAuthStore((state) => state.socket)
  const notificationSettings = useAuthStore((state) => state.authUser?.notificationSettings)

  useEffect(() => {
    if (!authSocket) return undefined
    return startCallSignaling(authSocket)
  }, [authSocket, startCallSignaling])

  useEffect(() => {
    const updateFocus = () => {
      setIsDocumentFocused(document.visibilityState === 'visible' && document.hasFocus())
    }
    window.addEventListener('focus', updateFocus)
    window.addEventListener('blur', updateFocus)
    document.addEventListener('visibilitychange', updateFocus)
    return () => {
      window.removeEventListener('focus', updateFocus)
      window.removeEventListener('blur', updateFocus)
      document.removeEventListener('visibilitychange', updateFocus)
    }
  }, [])

  useEffect(() => {
    if (!call || call.direction !== 'incoming' || call.phase !== 'ringing') return undefined

    const preferences = {
      callSounds: true,
      desktopNotifications: false,
      muteAllNotifications: false,
      videoCallNotifications: true,
      voiceCallNotifications: true,
      ...notificationSettings,
    }
    if (preferences.callSounds && !preferences.muteAllNotifications) {
      startCallRingtone(call.callType)
    }

    const notificationsEnabled = call.callType === 'video'
      ? preferences.videoCallNotifications
      : preferences.voiceCallNotifications
    if (
      preferences.desktopNotifications &&
      notificationsEnabled &&
      !preferences.muteAllNotifications &&
      !isDocumentFocused
    ) {
      void showDesktopNotification({
        title: call.peer?.fullName || 'Incoming call',
        body: `Incoming ${call.callType === 'video' ? 'video' : 'voice'} call...`,
        icon: call.peer?.profilepic || '/avatar.jpg',
        tag: `call-${call.callId}`,
        data: {
          type: 'call',
          callId: call.callId,
          callType: call.callType,
          url: '/',
        },
        actions: [
          { action: 'accept-call', title: 'Accept' },
          { action: 'decline-call', title: 'Decline' },
        ],
      }).catch((error) => {
        console.error('Could not display the incoming call notification:', error)
      })
    }

    return () => {
      stopCallRingtone()
      void dismissDesktopNotification(`call-${call.callId}`).catch((error) => {
        console.error('Could not dismiss the incoming call notification:', error)
      })
    }
  }, [call, isDocumentFocused, notificationSettings])

  useEffect(() => {
    if (!('serviceWorker' in navigator)) return undefined
    const handleNotificationAction = (event) => {
      const { type, callId, action } = event.data || {}
      const activeCall = useCallStore.getState().call
      if (
        type !== 'call-notification-action' ||
        activeCall?.callId !== callId ||
        activeCall.direction !== 'incoming' ||
        activeCall.phase !== 'ringing'
      ) return

      window.focus()
      if (action === 'accept-call') void useCallStore.getState().acceptCall()
      if (action === 'decline-call') useCallStore.getState().rejectCall()
    }
    navigator.serviceWorker.addEventListener('message', handleNotificationAction)
    return () => navigator.serviceWorker.removeEventListener('message', handleNotificationAction)
  }, [])

  useEffect(() => {
    if (!call?.connectedAt) return undefined
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [call?.connectedAt])

  useEffect(() => {
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStream
    }
  }, [localStream])

  useEffect(() => {
    if (remoteVideoRef.current) {
      remoteVideoRef.current.srcObject = remoteStream
      remoteVideoRef.current.muted = speakerMuted
    }
    if (remoteAudioRef.current) {
      remoteAudioRef.current.srcObject = remoteStream
      remoteAudioRef.current.muted = speakerMuted
    }
    const mediaElement = call?.callType === 'video' ? remoteVideoRef.current : remoteAudioRef.current
    if (remoteStream && mediaElement) {
      mediaElement.play()
        .then(() => setPlaybackBlocked(false))
        .catch(() => setPlaybackBlocked(true))
    }
  }, [call?.callType, remoteStream, speakerMuted])

  if (!call) return null

  const isIncoming = call.direction === 'incoming'
  const isVideo = call.callType === 'video'
  const hasRemoteVideo = Boolean(remoteStream?.getVideoTracks().some((track) => track.readyState === 'live'))
  const duration = call.connectedAt ? formatDuration(Math.max(0, now - call.connectedAt)) : null
  let statusText = 'Calling...'
  if (call.phase === 'requesting') statusText = 'Waiting for media permission...'
  else if (call.phase === 'connected') statusText = duration
  else if (call.phase === 'reconnecting') statusText = 'Reconnecting...'
  else if (call.phase === 'connecting') statusText = 'Connecting...'
  else if (isIncoming && call.phase === 'ringing') {
    statusText = `Incoming ${isVideo ? 'video' : 'voice'} call...`
  } else if (call.phase === 'ringing') statusText = 'Ringing...'

  return (
    <div className={`hama-call-overlay ${isVideo ? 'hama-call-overlay--video' : ''} ${isIncoming && call.phase === 'ringing' ? 'hama-call-overlay--incoming' : ''}`} role="dialog" aria-modal="true" aria-label={`${isVideo ? 'Video' : 'Voice'} call with ${call.peer?.fullName || 'contact'}`}>
      <section className="hama-call-card">
        {isVideo && (
          <div className="hama-call-stage">
            {hasRemoteVideo ? (
              <video ref={remoteVideoRef} className="hama-call-remote-video" autoPlay playsInline />
            ) : (
              <div className="hama-call-video-placeholder">
                <div className={`hama-call-avatar-wrap ${isIncoming && call.phase === 'ringing' ? 'is-ringing' : ''}`}>
                  <span aria-hidden="true" />
                  <img src={call.peer?.profilepic || '/avatar.jpg'} alt="" />
                </div>
                <span>{call.peer?.fullName}</span>
              </div>
            )}
            {localStream && (
              <div className="hama-call-local-preview">
                <video ref={localVideoRef} autoPlay muted playsInline />
                {isCameraOff && <span>Camera off</span>}
              </div>
            )}
          </div>
        )}

        <div className="hama-call-person">
          {!isVideo && (
            <div className={`hama-call-avatar-wrap ${isIncoming && call.phase === 'ringing' ? 'is-ringing' : ''}`}>
              <span aria-hidden="true" />
              <img src={call.peer?.profilepic || '/avatar.jpg'} alt="" />
            </div>
          )}
          <div>
            <h2>{call.peer?.fullName || 'ISANO CHAT contact'}</h2>
            <p>{statusText}</p>
          </div>
        </div>

        {remoteStream && !isVideo && (
          <audio ref={remoteAudioRef} autoPlay />
        )}
        {playbackBlocked && remoteStream && (
          <button
            type="button"
            className="hama-call-enable-audio"
            onClick={() => {
              const mediaElement = isVideo ? remoteVideoRef.current : remoteAudioRef.current
              mediaElement?.play()
                .then(() => setPlaybackBlocked(false))
                .catch((error) => console.error('Remote audio playback failed:', error))
            }}
          >
            Tap to enable call audio
          </button>
        )}

        <div className="hama-call-controls">
          {isIncoming && call.phase === 'ringing' ? (
            <>
              <button
                type="button"
                className="hama-call-control hama-call-control--accept"
                onClick={acceptCall}
                aria-label="Accept call"
                title="Accept call"
              >
                <Phone size={21} />
              </button>
              <button
                type="button"
                className="hama-call-control hama-call-control--end"
                onClick={rejectCall}
                aria-label="Reject call"
                title="Reject call"
              >
                <PhoneOff size={21} />
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                className={`hama-call-control ${speakerMuted ? 'is-off' : ''}`}
                onClick={() => setSpeakerSetting({ callId: speakerKey, muted: !speakerMuted })}
                aria-label={speakerMuted ? 'Turn speaker on' : 'Turn speaker off'}
                title={speakerMuted ? 'Turn speaker on' : 'Turn speaker off'}
              >
                {speakerMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
              </button>
              {localStream && (
                <button
                  type="button"
                  className={`hama-call-control ${isMuted ? 'is-off' : ''}`}
                  onClick={toggleMute}
                  aria-label={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                  title={isMuted ? 'Unmute microphone' : 'Mute microphone'}
                >
                  {isMuted ? <MicOff size={20} /> : <Mic size={20} />}
                </button>
              )}
              {isVideo && localStream && (
                <button
                  type="button"
                  className={`hama-call-control ${isCameraOff ? 'is-off' : ''}`}
                  onClick={toggleCamera}
                  aria-label={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                  title={isCameraOff ? 'Turn camera on' : 'Turn camera off'}
                >
                  {isCameraOff ? <VideoOff size={20} /> : <Video size={20} />}
                </button>
              )}
              <button
                type="button"
                className="hama-call-control hama-call-control--end"
                onClick={endCall}
                aria-label="End call"
                title="End call"
              >
                <PhoneOff size={21} />
              </button>
            </>
          )}
        </div>
      </section>
    </div>
  )
}

export default CallOverlay
