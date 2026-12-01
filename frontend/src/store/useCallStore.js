import { create } from 'zustand'
import { toast } from 'react-hot-toast'
import { useAuthStore } from './useAuthStore'
import { stopCallRingtone } from '../lib/notificationSounds'
import { dismissDesktopNotification } from '../lib/desktopNotifications'
import { getCachedIceServers, prefetchIceServers } from '../lib/iceServers'

const peerConfiguration = {
  iceCandidatePoolSize: 4,
  bundlePolicy: 'max-bundle',
}

let peerConnection = null
let localMedia = null
let remoteMedia = null
let signalingSocket = null
let signalingHandlers = null
let pendingLocalCandidates = []
let pendingRemoteCandidates = []
let pendingAcceptedCall = null
let disconnectedTimer = null
let connectionSetupTimer = null
let iceRestartInProgress = false
let iceRestartAttempts = 0
let deferLocalCandidates = false
let remoteDescriptionUpdateInProgress = false
let callEpoch = 0

const requestMedia = (callType) => {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('Calls require a secure connection and a browser with media support')
  }

  return navigator.mediaDevices.getUserMedia({
    audio: true,
    video: callType === 'video' ? { width: { ideal: 1280 }, height: { ideal: 720 } } : false,
  })
}

const mediaErrorMessage = (error, callType) => {
  if (error?.name === 'NotAllowedError' || error?.name === 'SecurityError') {
    return `Allow ${callType === 'video' ? 'camera and microphone' : 'microphone'} access to place the call`
  }
  if (error?.name === 'NotFoundError' || error?.name === 'DevicesNotFoundError') {
    return `No ${callType === 'video' ? 'camera or microphone' : 'microphone'} was found`
  }
  if (error?.name === 'NotReadableError' || error?.name === 'TrackStartError') {
    return `Your ${callType === 'video' ? 'camera or microphone' : 'microphone'} is already in use`
  }
  return error?.message || 'Could not access your microphone or camera'
}

const requestAcknowledgement = (socket, eventName, payload, timeoutMs = 12_000) =>
  new Promise((resolve, reject) => {
    if (!socket?.connected) {
      reject(new Error('Connection lost. Please reconnect and try again.'))
      return
    }

    const timer = setTimeout(() => reject(new Error('The call server did not respond')), timeoutMs)
    socket.emit(eventName, payload, (response) => {
      clearTimeout(timer)
      resolve(response)
    })
  })

const sendCandidate = (socket, callId, candidate) => {
  if (callId && !deferLocalCandidates) {
    socket.emit('iceCandidate', { callId, candidate })
  } else {
    pendingLocalCandidates.push(candidate)
  }
}

const flushLocalCandidates = (socket, callId) => {
  const candidates = pendingLocalCandidates
  pendingLocalCandidates = []
  candidates.forEach((candidate) => {
    socket.emit('iceCandidate', { callId, candidate })
  })
}

const flushRemoteCandidates = async (callId) => {
  const connection = peerConnection
  if (!connection?.remoteDescription) return

  const candidates = pendingRemoteCandidates.filter((item) => item.callId === callId)
  pendingRemoteCandidates = pendingRemoteCandidates.filter((item) => item.callId !== callId)
  for (const { candidate } of candidates) {
    if (peerConnection !== connection) return
    try {
      await connection.addIceCandidate(new RTCIceCandidate(candidate))
    } catch (error) {
      console.error('Could not apply a remote ICE candidate:', error)
    }
  }
}

const closeMedia = () => {
  clearTimeout(disconnectedTimer)
  disconnectedTimer = null
  clearTimeout(connectionSetupTimer)
  connectionSetupTimer = null
  iceRestartInProgress = false
  iceRestartAttempts = 0
  deferLocalCandidates = false
  remoteDescriptionUpdateInProgress = false

  if (peerConnection) {
    peerConnection.onicecandidate = null
    peerConnection.ontrack = null
    peerConnection.onconnectionstatechange = null
    peerConnection.oniceconnectionstatechange = null
    peerConnection.close()
    peerConnection = null
  }

  localMedia?.getTracks().forEach((track) => track.stop())
  localMedia = null
  remoteMedia = null
  pendingLocalCandidates = []
  pendingRemoteCandidates = []
  pendingAcceptedCall = null
}

const clearCall = (set) => {
  const callId = useCallStore.getState().call?.callId
  callEpoch += 1
  stopCallRingtone()
  if (callId) {
    void dismissDesktopNotification(`call-${callId}`).catch((error) => {
      console.error('Could not dismiss the incoming call notification:', error)
    })
  }
  closeMedia()
  set({
    call: null,
    localStream: null,
    remoteStream: null,
    isMuted: false,
    isCameraOff: false,
  })
}

const scheduleConnectionTimeout = (callId, get) => {
  clearTimeout(connectionSetupTimer)
  if (get().call?.callId !== callId || get().call.phase === 'connected') return
  connectionSetupTimer = setTimeout(() => {
    const call = get().call
    if (call?.callId === callId && call.phase !== 'connected') {
      toast.error('Could not establish the call. Check your network and try again.')
      get().endCall()
    }
  }, 30_000)
}

const updateConnectedStatus = (connection, get, set) => {
  const call = get().call
  const localTracks = localMedia?.getTracks() || []
  const remoteTracks = remoteMedia?.getTracks() || []
  const requiredRemoteKind = call?.callType === 'video' ? 'video' : 'audio'
  const hasLocalMedia = localTracks.some((track) => track.readyState === 'live')
  const hasRemoteMedia = remoteTracks.some(
    (track) => track.kind === requiredRemoteKind && track.readyState === 'live'
  )

  if (
    peerConnection !== connection ||
    connection.connectionState !== 'connected' ||
    !hasLocalMedia ||
    !hasRemoteMedia
  ) return

  clearTimeout(disconnectedTimer)
  disconnectedTimer = null
  clearTimeout(connectionSetupTimer)
  connectionSetupTimer = null
  set((state) => ({
    call: state.call
      ? {
          ...state.call,
          phase: 'connected',
          connectedAt: state.call.connectedAt || Date.now(),
        }
      : null,
  }))
}

const requestIceRestart = async (callId, connection, get, set) => {
  const call = get().call
  const { socket } = useAuthStore.getState()
  if (!call || call.callId !== callId || connection !== peerConnection || !socket?.connected) return

  if (call.direction !== 'outgoing') {
    try {
      await requestAcknowledgement(socket, 'requestIceRestart', { callId })
    } catch (error) {
      console.error('Could not request an ICE restart from the caller:', error)
    }
    return
  }

  if (iceRestartInProgress) return
  if (iceRestartAttempts >= 2) {
    toast.error('The call connection could not be recovered')
    get().endCall()
    return
  }

  iceRestartInProgress = true
  iceRestartAttempts += 1
  deferLocalCandidates = true
  try {
    const iceServers = await prefetchIceServers()
    if (peerConnection !== connection) return
    connection.setConfiguration({
      ...peerConfiguration,
      iceServers,
    })
    connection.restartIce?.()
    const offer = await connection.createOffer({ iceRestart: true })
    await connection.setLocalDescription(offer)
    const response = await requestAcknowledgement(socket, 'renegotiateCall', {
      callId,
      description: connection.localDescription.toJSON(),
    })
    if (!response?.success) {
      throw new Error(response?.message || 'The peer could not restart ICE')
    }
    set((state) => state.call?.callId === callId
      ? { call: { ...state.call, phase: 'reconnecting' } }
      : state)
    deferLocalCandidates = false
    flushLocalCandidates(socket, callId)
    clearTimeout(disconnectedTimer)
    disconnectedTimer = setTimeout(() => {
      if (
        peerConnection === connection &&
        ['disconnected', 'failed'].includes(connection.iceConnectionState)
      ) {
        void requestIceRestart(callId, connection, get, set)
      }
    }, 8_000)
  } catch (error) {
    if (peerConnection !== connection || get().call?.callId !== callId) return
    deferLocalCandidates = false
    console.error('Could not restart the call ICE connection:', error)
    if (iceRestartAttempts >= 2) {
      toast.error('The call connection could not be recovered')
      get().endCall()
    } else {
      disconnectedTimer = setTimeout(() => {
        if (
          peerConnection === connection &&
          ['disconnected', 'failed'].includes(connection.iceConnectionState)
        ) {
          void requestIceRestart(callId, connection, get, set)
        }
      }, 3_000)
    }
  } finally {
    if (peerConnection === connection) iceRestartInProgress = false
  }
}

const createPeerConnection = (socket, get, set, callId, callType, reserveTransceivers = false) => {
  const connection = new RTCPeerConnection({
    ...peerConfiguration,
    iceServers: getCachedIceServers(),
  })
  peerConnection = connection

  if (localMedia) {
    localMedia.getTracks().forEach((track) => connection.addTrack(track, localMedia))
  } else if (reserveTransceivers) {
    connection.addTransceiver('audio', { direction: 'sendrecv' })
    if (callType === 'video') connection.addTransceiver('video', { direction: 'sendrecv' })
  }

  prefetchIceServers().then((iceServers) => {
    if (peerConnection === connection) {
      connection.setConfiguration({ ...peerConfiguration, iceServers })
    }
  }).catch((error) => {
    console.error('Could not refresh call ICE servers:', error)
  })

  connection.ontrack = (event) => {
    if (peerConnection !== connection) return
    if (!remoteMedia) remoteMedia = new MediaStream()
    const incomingTracks = event.streams[0]?.getTracks() || [event.track]
    incomingTracks.forEach((track) => {
      if (!remoteMedia.getTracks().some((existingTrack) => existingTrack.id === track.id)) {
        remoteMedia.addTrack(track)
      }
    })
    set({ remoteStream: new MediaStream(remoteMedia.getTracks()) })
    updateConnectedStatus(connection, get, set)
  }

  connection.onicecandidate = (event) => {
    if (event.candidate && peerConnection === connection) {
      const currentCallId = get().call?.callId || callId
      sendCandidate(socket, currentCallId, event.candidate.toJSON())
    }
  }

  connection.onconnectionstatechange = () => {
    if (peerConnection !== connection) return

    if (connection.connectionState === 'connected') {
      updateConnectedStatus(connection, get, set)
    } else if (connection.connectionState === 'disconnected' || connection.connectionState === 'failed') {
      set((state) => state.call?.callId
        ? { call: { ...state.call, phase: 'reconnecting' } }
        : state)
      clearTimeout(disconnectedTimer)
      disconnectedTimer = setTimeout(() => {
        if (
          peerConnection === connection &&
          ['disconnected', 'failed'].includes(connection.iceConnectionState)
        ) {
          void requestIceRestart(get().call?.callId, connection, get, set)
        }
      }, connection.connectionState === 'failed' ? 0 : 3_000)
    }
  }

  connection.oniceconnectionstatechange = () => {
    if (peerConnection !== connection) return
    if (connection.iceConnectionState === 'connected' || connection.iceConnectionState === 'completed') {
      clearTimeout(disconnectedTimer)
      disconnectedTimer = null
      iceRestartAttempts = 0
      updateConnectedStatus(connection, get, set)
    } else if (connection.iceConnectionState === 'failed') {
      void requestIceRestart(get().call?.callId, connection, get, set)
    }
  }

  return connection
}

const attachLocalTracks = async (connection, stream) => {
  for (const track of stream.getTracks()) {
    const transceiver = connection.getTransceivers().find(
      (item) => item.receiver.track.kind === track.kind
    )
    if (transceiver) {
      await transceiver.sender.replaceTrack(track)
    } else {
      connection.addTrack(track, stream)
    }
  }
}

const applyAcceptedCall = async (callId, answer, get, set) => {
  const call = get().call
  const connection = peerConnection
  if (!call || call.direction !== 'outgoing' || !connection) return
  if (call.callId && call.callId !== callId) return

  try {
    remoteDescriptionUpdateInProgress = true
    await connection.setRemoteDescription(new RTCSessionDescription(answer))
    if (peerConnection === connection) remoteDescriptionUpdateInProgress = false
    if (get().call?.callId !== callId || peerConnection !== connection) return
    await flushRemoteCandidates(callId)
    set((state) => ({
      call: state.call?.callId === callId
        ? state.call.phase === 'connected' ? state.call : { ...state.call, phase: 'connecting' }
        : state.call,
    }))
    scheduleConnectionTimeout(callId, get)
  } catch (error) {
    if (peerConnection !== connection || get().call?.callId !== callId) return
    remoteDescriptionUpdateInProgress = false
    console.error('Could not apply the call answer:', error)
    toast.error('Could not connect the call')
    get().endCall()
  }
}

const applyRenegotiation = async ({ callId, description } = {}, get, set) => {
  const call = get().call
  const connection = peerConnection
  const { socket } = useAuthStore.getState()
  if (
    !call ||
    call.callId !== callId ||
    !connection ||
    !socket?.connected ||
    !['offer', 'answer'].includes(description?.type) ||
    typeof description.sdp !== 'string'
  ) return

  try {
    remoteDescriptionUpdateInProgress = true
    await connection.setRemoteDescription(new RTCSessionDescription(description))
    if (peerConnection === connection) remoteDescriptionUpdateInProgress = false
    if (peerConnection !== connection || get().call?.callId !== callId) return
    await flushRemoteCandidates(callId)

    if (description.type === 'offer') {
      const answer = await connection.createAnswer()
      deferLocalCandidates = true
      await connection.setLocalDescription(answer)
      const response = await requestAcknowledgement(socket, 'renegotiateCall', {
        callId,
        description: connection.localDescription.toJSON(),
      })
      if (!response?.success) {
        throw new Error(response?.message || 'The peer could not resume the call')
      }
      deferLocalCandidates = false
      flushLocalCandidates(socket, callId)
    }

    set((state) => state.call?.callId === callId
      ? { call: { ...state.call, phase: 'reconnecting' } }
      : state)
    updateConnectedStatus(connection, get, set)
  } catch (error) {
    if (peerConnection !== connection || get().call?.callId !== callId) return
    remoteDescriptionUpdateInProgress = false
    deferLocalCandidates = false
    console.error('Could not renegotiate the call:', error)
    toast.error('The call connection could not be restored')
    get().endCall()
  }
}

const applyRemoteCandidate = async ({ callId, candidate }, get) => {
  const call = get().call
  if (!call || (call.callId && call.callId !== callId)) return

  if (!call.callId || !peerConnection?.remoteDescription || remoteDescriptionUpdateInProgress) {
    pendingRemoteCandidates.push({ callId, candidate })
    return
  }

  try {
    await peerConnection.addIceCandidate(new RTCIceCandidate(candidate))
  } catch (error) {
    console.error('Could not apply a remote ICE candidate:', error)
  }
}

export const useCallStore = create((set, get) => ({
  call: null,
  localStream: null,
  remoteStream: null,
  isMuted: false,
  isCameraOff: false,

  startCallSignaling: (socket) => {
    if (!socket) return () => {}

    if (signalingSocket && signalingSocket !== socket && signalingHandlers) {
      Object.entries(signalingHandlers).forEach(([eventName, handler]) => {
        signalingSocket.off(eventName, handler)
      })
    }

    if (signalingSocket !== socket || !signalingHandlers) {
      signalingSocket = socket

      signalingHandlers = {
        connect: () => {
          const call = get().call
          if (!call?.callId) return

          socket.emit('resumeCall', { callId: call.callId }, (response) => {
            if (!response?.success) {
              console.error('Could not resume call signaling:', response?.message)
              toast.error('The call could not reconnect')
              clearCall(set)
              return
            }
            if (response.status === 'active') {
              set((state) => state.call?.callId === call.callId
                ? { call: { ...state.call, phase: 'reconnecting' } }
                : state)
              if (peerConnection) updateConnectedStatus(peerConnection, get, set)
              if (peerConnection && ['failed', 'disconnected'].includes(peerConnection.iceConnectionState)) {
                void requestIceRestart(call.callId, peerConnection, get, set)
              }
            } else if (response.status === 'ringing' && call.direction === 'incoming') {
              set((state) => state.call?.callId === call.callId
                ? { call: { ...state.call, phase: 'ringing' } }
                : state)
            }
          })
        },
        incomingCall: (data) => {
          if (
            !data?.callId ||
            !data?.caller?._id ||
            !data?.offer?.sdp ||
            !['audio', 'video'].includes(data.callType)
          ) return
          if (get().call) {
            if (get().call.callId === data.callId) return
            socket.emit('rejectCall', { callId: data.callId })
            return
          }

          set({
            call: {
              callId: data.callId,
              sessionId: data.callId,
              peer: data.caller,
              callType: data.callType,
              direction: 'incoming',
              phase: 'ringing',
              offer: data.offer,
            },
          })
        },
        callAccepted: ({ callId, answer } = {}) => {
          if (!callId || !answer) return
          const call = get().call
          if (call?.direction !== 'outgoing') return
          if (!call.callId) {
            pendingAcceptedCall = { callId, answer }
            return
          }
          if (call.callId === callId) void applyAcceptedCall(callId, answer, get, set)
        },
        callRejected: ({ callId, reason } = {}) => {
          const call = get().call
          if (!call || (call.callId && call.callId !== callId)) return
          toast(reason === 'rejected' ? 'Call declined' : 'The user is unavailable')
          clearCall(set)
        },
        iceCandidate: (data) => {
          void applyRemoteCandidate(data, get)
        },
        renegotiateCall: (data) => {
          void applyRenegotiation(data, get, set)
        },
        iceRestartRequested: ({ callId } = {}) => {
          const call = get().call
          if (
            call?.direction === 'outgoing' &&
            call.callId === callId &&
            peerConnection
          ) {
            void requestIceRestart(callId, peerConnection, get, set)
          }
        },
        callPeerDisconnected: ({ callId } = {}) => {
          set((state) => state.call?.callId === callId
            ? {
                call: state.call.phase === 'ringing'
                  ? state.call
                  : { ...state.call, phase: 'reconnecting' },
              }
            : state)
        },
        callPeerReconnected: ({ callId } = {}) => {
          const call = get().call
          if (call?.callId !== callId) return
          if (call.direction === 'incoming' && !peerConnection) {
            set((state) => state.call?.callId === callId
              ? { call: { ...state.call, phase: 'ringing' } }
              : state)
            return
          }
          if (!peerConnection) return
          updateConnectedStatus(peerConnection, get, set)
          if (['failed', 'disconnected'].includes(peerConnection.iceConnectionState)) {
            if (call.direction === 'outgoing') {
              void requestIceRestart(callId, peerConnection, get, set)
            } else {
              const { socket: currentSocket } = useAuthStore.getState()
              void requestAcknowledgement(currentSocket, 'requestIceRestart', { callId })
                .catch((error) => console.error('Could not request an ICE restart:', error))
            }
          }
        },
        callEnded: ({ callId, reason } = {}) => {
          const call = get().call
          if (!call || (call.callId && call.callId !== callId)) return
          if (reason === 'timeout') toast(call.direction === 'incoming' ? 'Missed call' : 'No answer')
          else if (reason === 'disconnected') toast('The other user disconnected')
          clearCall(set)
        },
        disconnect: () => {
          if (!get().call) return
          set((state) => state.call
            ? {
                call: state.call.phase === 'ringing'
                  ? state.call
                  : { ...state.call, phase: 'reconnecting' },
              }
            : state)
        },
      }

      Object.entries(signalingHandlers).forEach(([eventName, handler]) => {
        socket.on(eventName, handler)
      })
    }

    return () => {
      if (signalingSocket !== socket) return
      if (signalingHandlers) {
        Object.entries(signalingHandlers).forEach(([eventName, handler]) => {
          socket.off(eventName, handler)
        })
      }
      signalingSocket = null
      signalingHandlers = null
      if (get().call) get().endCall()
    }
  },

  startCall: async (peer, callType) => {
    const { authUser, socket } = useAuthStore.getState()
    if (!authUser?._id) {
      toast.error('Sign in before starting a call')
      return
    }
    if (!socket?.connected) {
      toast.error('Connect to ISANO CHAT before starting a call')
      return
    }
    if (!peer?._id || !['audio', 'video'].includes(callType)) {
      toast.error('Select a contact to call')
      return
    }
    if (get().call) {
      toast.error('Finish the current call before starting another')
      return
    }

    const epoch = ++callEpoch
    set({
      call: {
        callId: null,
        sessionId: epoch,
        peer,
        callType,
        direction: 'outgoing',
        phase: 'calling',
      },
      localStream: null,
      remoteStream: null,
      isMuted: false,
      isCameraOff: false,
    })

    const mediaPromise = Promise.resolve()
      .then(() => requestMedia(callType))
      .then((stream) => ({ stream }), (error) => ({ error }))
    void mediaPromise.then(({ stream }) => {
      if (epoch !== callEpoch) stream?.getTracks().forEach((track) => track.stop())
    })

    try {
      const connection = createPeerConnection(socket, get, set, null, callType, true)
      const offer = await connection.createOffer()
      await connection.setLocalDescription(offer)
      if (epoch !== callEpoch) return

      const response = await requestAcknowledgement(socket, 'callUser', {
        receiverId: String(peer._id),
        callType,
        offer: connection.localDescription.toJSON(),
      })
      if (epoch !== callEpoch) {
        if (response?.success && response.callId && socket.connected) {
          socket.emit('endCall', { callId: response.callId })
        }
        return
      }
      if (!response?.success || !response.callId) {
        throw new Error(response?.message || 'Could not start the call')
      }

      set((state) => state.call
        ? { call: { ...state.call, callId: response.callId, phase: 'ringing' } }
        : state)
      flushLocalCandidates(socket, response.callId)

      if (pendingAcceptedCall?.callId === response.callId) {
        const answer = pendingAcceptedCall.answer
        pendingAcceptedCall = null
        await applyAcceptedCall(response.callId, answer, get, set)
      }
      await flushRemoteCandidates(response.callId)

      const mediaResult = await mediaPromise
      if (epoch !== callEpoch) {
        mediaResult.stream?.getTracks().forEach((track) => track.stop())
        return
      }
      if (mediaResult.error) throw mediaResult.error

      localMedia = mediaResult.stream
      set({ localStream: localMedia })
      await attachLocalTracks(connection, localMedia)
      updateConnectedStatus(connection, get, set)
    } catch (error) {
      if (epoch !== callEpoch) return
      console.error('Could not start the call:', error)
      const activeCallId = get().call?.callId
      if (activeCallId && socket.connected) socket.emit('endCall', { callId: activeCallId })
      clearCall(set)
      toast.error(mediaErrorMessage(error, callType))
    }
  },

  acceptCall: async () => {
    const { call } = get()
    const { socket } = useAuthStore.getState()
    if (!call || call.direction !== 'incoming' || !call.offer) return
    if (!socket?.connected) {
      toast.error('Connection lost. Please reconnect and try again.')
      clearCall(set)
      return
    }

    const epoch = ++callEpoch
    set((state) => state.call ? { call: { ...state.call, phase: 'requesting' } } : state)
    let connection = null

    try {
      localMedia = await requestMedia(call.callType)
      if (epoch !== callEpoch) {
        localMedia.getTracks().forEach((track) => track.stop())
        localMedia = null
        return
      }
      set({ localStream: localMedia })

      connection = createPeerConnection(socket, get, set, call.callId, call.callType)
      remoteDescriptionUpdateInProgress = true
      await connection.setRemoteDescription(new RTCSessionDescription(call.offer))
      if (peerConnection === connection) remoteDescriptionUpdateInProgress = false
      if (epoch !== callEpoch || peerConnection !== connection) return
      await flushRemoteCandidates(call.callId)
      const answer = await connection.createAnswer()
      await connection.setLocalDescription(answer)
      if (epoch !== callEpoch || peerConnection !== connection) return

      const response = await requestAcknowledgement(socket, 'acceptCall', {
        callId: call.callId,
        answer: connection.localDescription.toJSON(),
      })
      if (epoch !== callEpoch || peerConnection !== connection) return
      if (!response?.success) {
        throw new Error(response?.message || 'Could not accept the call')
      }

      set((state) => state.call
        ? {
            call: state.call.phase === 'connected'
              ? state.call
              : { ...state.call, phase: 'connecting' },
          }
        : state)
      scheduleConnectionTimeout(call.callId, get)
      flushLocalCandidates(socket, call.callId)
    } catch (error) {
      if (peerConnection === connection) remoteDescriptionUpdateInProgress = false
      if (epoch !== callEpoch) return
      console.error('Could not accept the call:', error)
      if (socket.connected) {
        socket.emit('rejectCall', { callId: call.callId })
      }
      clearCall(set)
      toast.error(mediaErrorMessage(error, call.callType))
    }
  },

  rejectCall: () => {
    const { call } = get()
    const { socket } = useAuthStore.getState()
    if (call?.callId && socket?.connected) {
      socket.emit('rejectCall', { callId: call.callId })
    }
    clearCall(set)
  },

  endCall: () => {
    const { call } = get()
    const { socket } = useAuthStore.getState()
    if (call?.callId && socket?.connected) {
      socket.emit('endCall', { callId: call.callId })
    }
    clearCall(set)
  },

  toggleMute: () => {
    const nextMuted = !get().isMuted
    localMedia?.getAudioTracks().forEach((track) => {
      track.enabled = !nextMuted
    })
    set({ isMuted: nextMuted })
  },

  toggleCamera: () => {
    const nextCameraOff = !get().isCameraOff
    localMedia?.getVideoTracks().forEach((track) => {
      track.enabled = !nextCameraOff
    })
    set({ isCameraOff: nextCameraOff })
  },
}))
