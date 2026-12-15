// Свой раздел, добавленный в панели: заголовок и папки его окон.
import FolderGrid from '../FolderGrid.jsx'

export default function CustomSection({ page, wins, openSection }) {
  return (
    <section id={page.key}>
      <h2>{page.title}</h2>
      <FolderGrid wins={wins} pageColor={page.color} onOpen={(key) => openSection({ id: key })} />
    </section>
  )
}
