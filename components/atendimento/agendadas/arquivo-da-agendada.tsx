import { FileText, Image as ImageIcon, Mic, Video } from "lucide-react";

import {
  rotuloDaMidia,
  type MidiaDaAgendada,
} from "@/lib/domain/mensagem-agendada";

// O arquivo de uma mensagem agendada, na lista e no dialogo: icone do tipo e
// o nome. Sem previa nem tocador: ate o envio, a policy de leitura do balde
// nao mostra o arquivo a ninguem.
const ICONES = {
  ptt: Mic,
  audio: Mic,
  image: ImageIcon,
  video: Video,
  document: FileText,
} as const;

export function ArquivoDaAgendada({ midia }: { midia: MidiaDaAgendada }) {
  const Icone = ICONES[midia.tipo];
  return (
    <p className="flex min-w-0 items-center gap-1.5 text-[13px] text-foreground">
      <Icone aria-hidden className="size-4 shrink-0 text-text-secondary" />
      <span className="sr-only">Arquivo: </span>
      <span className="truncate">{rotuloDaMidia(midia)}</span>
    </p>
  );
}
