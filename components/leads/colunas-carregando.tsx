import { Skeleton } from "@/components/ui/skeleton";

// Colunas do Kanban carregando, no desenho das colunas reais (afundadas, com
// cartoes claros). Usada pelo loading.tsx da rota e pelo leads-client, com
// uma coluna por etapa da jornada.
//
// A faixa das setas (20/10/2026) tambem e reservada, com a mesma altura e o
// mesmo vao da FaixaDeRolagem do kanban-board: antes de medir, o Kanban
// mostra a faixa (LIMITES_ANTES_DE_MEDIR), entao o quadro nao desce quando a
// lista chega.
//
// Altura (01/12/2026): como o quadro real, ocupa a altura que sobra e as
// colunas vao ate o pe, com o mesmo minimo de 360px.
export function ColunasCarregando({ colunas }: { colunas: number }) {
  return (
    <div aria-hidden className="flex min-h-0 flex-1 flex-col gap-1">
      <div className="flex items-center gap-2 pt-2 pb-1">
        <div className="flex items-center gap-1">
          <Skeleton className="size-10 rounded-md" />
          <Skeleton className="size-10 rounded-md" />
        </div>
        <Skeleton className="h-3 w-64 max-w-full" />
      </div>
      <div className="grid min-h-[360px] flex-1 auto-cols-[minmax(228px,1fr)] grid-flow-col grid-rows-1 gap-3 overflow-x-hidden pb-2">
        {Array.from({ length: Math.max(colunas, 1) }).map((_, coluna) => (
          <div
            key={coluna}
            className="flex min-h-0 flex-col gap-[9px] overflow-hidden rounded-card bg-surface-4 p-2.5"
          >
            <div className="grid gap-1">
              <div className="flex h-7 items-center gap-2 px-1">
                <Skeleton className="size-3.5 rounded-sm bg-card" />
                <Skeleton className="h-3 w-2/5 bg-card" />
              </div>
            </div>
            {Array.from({ length: 3 }).map((_, cartao) => (
              <div
                key={cartao}
                className="grid gap-2 rounded-xl border border-border bg-card p-[11px]"
              >
                <Skeleton className="h-3.5 w-4/5" />
                <Skeleton className="h-3 w-3/5" />
                <Skeleton className="h-5 w-2/5 rounded-full" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
