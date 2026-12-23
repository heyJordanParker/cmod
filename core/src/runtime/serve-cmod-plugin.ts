import { serveConversations } from './conversations.js'
import type { ServeCmodPlugin } from './lifecycle.js'
import { serveParts } from './parts.js'
import { serveWidgets } from './widgets.js'

export const serveCmodPlugin: ServeCmodPlugin = ({ claude, router, store, project, report, clear, tellRefusedPress, parts, redraw, markdownIn, markdownDrawing, rowDrawing, tellStylers, replies, redrawParts }) => {
  const conversations = serveConversations({ claude, router, store, project, report, clear, sessionCode: (name) => served.providers(name), ...(replies === undefined ? {} : { replies }) })
  const widgets = serveWidgets({ claude, rest: redraw, router, store, report, turnClosedBy: (rowId) => conversations.turnClosedBy(rowId), parts, markdownIn, tellStore: (part) => conversations.tellStore(part), ...(redrawParts === undefined ? {} : { redrawParts }) })
  const served = serveParts({ claude, router, report, tellRefusedPress, widgets, parts, tellPace: redraw.tell, tellStylers, ...(markdownDrawing === undefined ? {} : { markdownDrawing }), ...(rowDrawing === undefined ? {} : { rowDrawing }), tellUi: (event, payload) => conversations.tellUi(event, payload), tellProviders: (names) => conversations.tellProviders(names) })
  conversations.serveUi(served.ui)
  conversations.onTurnClosed((turn) => served.turnClosed(turn))
  return { conversations, widgets, parts: served }
}
