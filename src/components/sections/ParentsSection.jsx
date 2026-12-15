// Раздел «Родителям»: заголовок и сетка папок окон.
import FolderGrid from '../FolderGrid.jsx'

export default function ParentsSection({ page, wins, openSection }) {
  return (
    <section id="parents">
      <h2>{page.title}</h2>
      <FolderGrid wins={wins} pageColor={page.color} onOpen={(key) => openSection({ id: key })} />
    </section>
  )
}
