let ringtoneContext = null
let ringtoneTimer = null

export const playMessageNotificationSound = () => {
    try {
        const context = new window.AudioContext()
        const oscillator = context.createOscillator()
        const gain = context.createGain()
        oscillator.type = 'sine'
        oscillator.frequency.value = 880
        gain.gain.setValueAtTime(0.0001, context.currentTime)
        gain.gain.exponentialRampToValueAtTime(0.11, context.currentTime + 0.02)
        gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + 0.22)
        oscillator.connect(gain)
        gain.connect(context.destination)
        oscillator.start()
        oscillator.stop(context.currentTime + 0.23)
        oscillator.onended = () => { void context.close() }
        if (context.state === 'suspended') {
            void context.resume().catch((error) => {
                console.info('Notification sound playback was blocked by the browser.', error)
            })
        }
    } catch (error) {
        console.info('Notification sound is unavailable until audio playback is allowed.', error)
    }
}

export const startCallRingtone = (callType) => {
    stopCallRingtone()
    try {
        ringtoneContext = new window.AudioContext()
        const frequency = callType === 'video' ? 660 : 520
        const ringOnce = () => {
            if (!ringtoneContext || ringtoneContext.state === 'closed') return
            const oscillator = ringtoneContext.createOscillator()
            const gain = ringtoneContext.createGain()
            const now = ringtoneContext.currentTime
            oscillator.type = 'sine'
            oscillator.frequency.value = frequency
            gain.gain.setValueAtTime(0.0001, now)
            gain.gain.setValueAtTime(0.13, now + 0.03)
            gain.gain.setValueAtTime(0.13, now + 0.2)
            gain.gain.setValueAtTime(0.0001, now + 0.25)
            gain.gain.setValueAtTime(0.13, now + 0.34)
            gain.gain.setValueAtTime(0.0001, now + 0.56)
            oscillator.connect(gain)
            gain.connect(ringtoneContext.destination)
            oscillator.start(now)
            oscillator.stop(now + 0.58)
            oscillator.onended = () => {
                oscillator.disconnect()
                gain.disconnect()
            }
        }
        ringOnce()
        ringtoneTimer = window.setInterval(ringOnce, 2500)
        if (ringtoneContext.state === 'suspended') {
            void ringtoneContext.resume().catch((error) => {
                console.info('Incoming call ringtone playback was blocked by the browser.', error)
            })
        }
    } catch (error) {
        console.info('Incoming call ringtone is unavailable until audio playback is allowed.', error)
        stopCallRingtone()
    }
}

export const stopCallRingtone = () => {
    if (ringtoneTimer) window.clearInterval(ringtoneTimer)
    ringtoneTimer = null
    if (ringtoneContext && ringtoneContext.state !== 'closed') {
        void ringtoneContext.close()
    }
    ringtoneContext = null
}
