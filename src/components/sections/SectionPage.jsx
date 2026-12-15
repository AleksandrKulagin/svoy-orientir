// Диспетчер разделов страницы: по ключу раздела выбирает, как его рисовать.
// Зашитые разделы имеют свою вёрстку («Подручный», «Глоссарий», «Тарифы»),
// остальные — обычный раздел с сеткой папок.
import ParentsSection from './ParentsSection.jsx'
import SpecialistsSection from './SpecialistsSection.jsx'
import HandySection from './HandySection.jsx'
import GlossarySection from './GlossarySection.jsx'
import TariffsSection from './TariffsSection.jsx'
import CustomSection from './CustomSection.jsx'

export default function SectionPage({ page, wins, sections, tariffCards, tariffIntro, openSection }) {
  const common = { page, wins, openSection }
  switch (page.key) {
    case 'parents': return <ParentsSection {...common} />
    case 'specialists': return <SpecialistsSection {...common} />
    case 'handy': return <HandySection {...common} />
    case 'glossary': return <GlossarySection {...common} />
    case 'tariffs': return <TariffsSection {...common} tariffCards={tariffCards} tariffIntro={tariffIntro} />
    default: return <CustomSection {...common} />
  }
}
