// Раздел «Глоссарий»: алфавит (каждая буква открывает окно с терминами)
// и папки окон-разделов под ним.
import FolderGrid from '../FolderGrid.jsx'
import { LETTERS } from '../../data/constants.js'
import cursor from '../../assets/cursor.webp'

export default function GlossarySection({ page, wins, openSection }) {
  return (
    <section id="glossary">
      <h2>
        {page.title}{' '}
        <img className="cursor" src={cursor} alt="" />
      </h2>
      <div className="letters">
        {LETTERS.map((l) => (
          <button key={l} type="button" aria-haspopup="dialog" onClick={() => openSection({ letter: l })}>{l}</button>
        ))}
      </div>
      <FolderGrid wins={wins} pageColor={page.color} onOpen={(key) => openSection({ id: key })} />
    </section>
  )
}
