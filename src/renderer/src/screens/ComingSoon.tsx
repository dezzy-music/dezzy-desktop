import { Icon } from '../components/Icon'
import { TopBar } from '../components/Layout'

export function ComingSoon({ title, icon, text }: { title: string; icon: string; text: string }) {
  return (
    <>
      <TopBar />
      <div className="scroll">
        <div className="hello">
          <h1>{title}</h1>
        </div>
        <div className="empty">
          <Icon name={icon} size={40} />
          <b>Pronto</b>
          <span>{text}</span>
        </div>
      </div>
    </>
  )
}
