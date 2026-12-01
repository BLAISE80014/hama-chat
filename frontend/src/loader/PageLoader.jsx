import { Bell, Heart, MessageCircle, Rocket, Send, UsersRound } from 'lucide-react'
import './PageLoader.css'

const PageLoader = () => (
    <main className="isano-loader" role="status" aria-live="polite" aria-label="Initializing IsanoChat">
        <div className="isano-loader__backdrop" aria-hidden="true">
            <span className="isano-loader__corner isano-loader__corner--top" />
            <span className="isano-loader__corner isano-loader__corner--bottom-left" />
            <span className="isano-loader__corner isano-loader__corner--bottom-right" />
            <span className="isano-loader__horizon" />
        </div>

        <MessageCircle className="isano-loader__decoration isano-loader__decoration--chat" aria-hidden="true" />
        <UsersRound className="isano-loader__decoration isano-loader__decoration--community" aria-hidden="true" />
        <Heart className="isano-loader__decoration isano-loader__decoration--heart" aria-hidden="true" />
        <Bell className="isano-loader__decoration isano-loader__decoration--bell" aria-hidden="true" />
        <Send className="isano-loader__decoration isano-loader__decoration--send" aria-hidden="true" />

        <section className="isano-loader__content">
            <div className="isano-loader__logo-wrap" aria-hidden="true">
                <span className="isano-loader__logo-orbit" />
                <span className="isano-loader__logo-streak isano-loader__logo-streak--one" />
                <span className="isano-loader__logo-streak isano-loader__logo-streak--two" />
                <span className="isano-loader__logo-streak isano-loader__logo-streak--three" />
                <img className="isano-loader__logo" src="/favicon.svg" alt="" />
            </div>

            <h1 className="isano-loader__title">
                <span>Isano</span><span className="isano-loader__title-accent">Chat</span>
            </h1>
            <p className="isano-loader__tagline">Connecting People, Building Friendships.</p>
            <span className="isano-loader__underline" aria-hidden="true" />

            <div className="isano-loader__spinner" aria-hidden="true">
                {Array.from({ length: 12 }, (_, index) => (
                    <span key={index} style={{ '--dot-index': index }} />
                ))}
            </div>

            <p className="isano-loader__status">
                Initializing <span>IsanoChat</span>...
            </p>
            <div className="isano-loader__message">
                <Rocket className="isano-loader__rocket" size={25} aria-hidden="true" />
                <span>Connecting to your conversations...</span>
            </div>
        </section>
    </main>
)

export default PageLoader
