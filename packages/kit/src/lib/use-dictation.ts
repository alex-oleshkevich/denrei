import { useEffect, useRef, useState } from "react"

type RecognitionResult = { isFinal: boolean; 0: { transcript: string } }
type RecognitionEvent = { resultIndex: number; results: ArrayLike<RecognitionResult> }
type Recognition = {
    continuous: boolean
    interimResults: boolean
    onresult: ((event: RecognitionEvent) => void) | null
    onerror: ((event: { error: string }) => void) | null
    onend: (() => void) | null
    start: () => void
    stop: () => void
}
type RecognitionConstructor = new () => Recognition
type SpeechWindow = { SpeechRecognition?: RecognitionConstructor; webkitSpeechRecognition?: RecognitionConstructor }

const recognitionConstructor = () => {
    const speech = window as unknown as SpeechWindow
    return speech.SpeechRecognition ?? speech.webkitSpeechRecognition
}

export function useDictation(onText: (text: string) => void) {
    const [isSupported] = useState(() => recognitionConstructor() !== undefined)
    const [isListening, setListening] = useState(false)
    const [error, setError] = useState<"blocked" | null>(null)
    const recognition = useRef<Recognition | null>(null)
    const latestOnText = useRef(onText)

    useEffect(() => {
        latestOnText.current = onText
    })
    useEffect(() => () => recognition.current?.stop(), [])

    const start = () => {
        const Recognizer = recognitionConstructor()
        if (!Recognizer) return
        const next = new Recognizer()
        next.continuous = true
        next.interimResults = false
        next.onresult = ({ resultIndex, results }) => {
            for (let index = resultIndex; index < results.length; index++) {
                const result = results[index]
                if (result?.isFinal) latestOnText.current(result[0].transcript.trim())
            }
        }
        next.onerror = ({ error: reason }) => {
            if (reason === "not-allowed") setError("blocked")
        }
        next.onend = () => setListening(false)
        recognition.current = next
        setError(null)
        setListening(true)
        next.start()
    }

    const stop = () => recognition.current?.stop()

    return { isSupported, isListening, start, stop, error }
}
