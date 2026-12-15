// Раздел «Специалистам»: заголовок и сетка папок в ряд «игрушек» (toy-row).
import FolderGrid from '../FolderGrid.jsx'

export default function SpecialistsSection({ page, wins, openSection }) {
  return (
    <section id="specialists">
      <h2>{page.title}</h2>
      <FolderGrid wins={wins} pageColor={page.color} cls="toy-row" onOpen={(key) => openSection({ id: key })} />
    </section>
  )
}
