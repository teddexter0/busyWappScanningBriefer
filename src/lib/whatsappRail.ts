export type RailSlot = { left: number; top: number; panelLeft: number }
type Interval = { top: number; bottom: number }

const CHAT_LIST = "#pane-side, [aria-label='Chat list']"
const RAIL_CONTROLS = "button, [role='button'], [role='tab'], a[href], [tabindex='0']"
const LAUNCHER_SIZE = 40
const GAP = 8

export function findRailSlot(height: number, controls: Interval[]): number | undefined {
  const sorted = [...controls].sort((a, b) => a.top - b.top)
  let edge = GAP
  for (const control of sorted) {
    if (edge > GAP && control.top - edge >= LAUNCHER_SIZE + GAP * 2) return edge + GAP
    edge = Math.max(edge, control.bottom)
  }
  if (edge > GAP && height - edge >= LAUNCHER_SIZE + GAP * 2) return edge + GAP
}

export function watchRailSlot(onChange: (slot: RailSlot | undefined) => void): () => void {
  let rail: Element | undefined
  let frame: number | undefined
  let previous: RailSlot | undefined

  function measure() {
    frame = undefined
    const chatList = document.querySelector(CHAT_LIST)
    const width = Math.round(chatList?.getBoundingClientRect().left ?? 0)
    const height = document.documentElement.clientHeight
    rail = undefined
    let slot: RailSlot | undefined

    if (width >= LAUNCHER_SIZE + GAP && width <= 104) {
      const center = width / 2
      rail = document.elementsFromPoint(center, height / 2).find((element) => {
        const box = element.getBoundingClientRect()
        return box.left <= 3 && box.right <= width + 2 && box.height >= height * 0.75
      })
      if (rail) {
        const controls = [...rail.querySelectorAll(RAIL_CONTROLS)]
          .filter((element) => getComputedStyle(element).visibility === "visible")
          .map((element) => element.getBoundingClientRect())
          .filter((box) => box.width > 0 && box.height > 0 && box.top < height && box.bottom > 0)
        const top = findRailSlot(height, controls)
        if (top !== undefined) slot = { left: Math.round((width - LAUNCHER_SIZE) / 2), top, panelLeft: width + GAP }
      }
    }
    if (previous?.left === slot?.left && previous?.top === slot?.top && previous?.panelLeft === slot?.panelLeft) return
    previous = slot
    onChange(slot)
  }

  function schedule() {
    frame ??= requestAnimationFrame(measure)
  }

  const observer = new MutationObserver((records) => {
    if (!rail?.isConnected || records.some(({ target }) => rail?.contains(target) || target.contains(rail ?? null))) schedule()
  })
  observer.observe(document.body, { childList: true, subtree: true })
  window.addEventListener("resize", schedule)
  measure()
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame)
    observer.disconnect()
    window.removeEventListener("resize", schedule)
  }
}
