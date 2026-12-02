"use client";

import { LogIn } from "lucide-react";
import { useTransition } from "react";
import { toast } from "sonner";

import { entrarNaClinicaAction } from "@/app/(admin)/painel-geral/actions";
import { TEXTOS_DO_PAINEL } from "@/components/painel-geral/painel-geral";
import { Button } from "@/components/ui/button";

// "Entrar na clínica" no detalhe do Painel geral (pedido do dono de
// 02/12/2026). Deu certo: a acao leva ao Inicio da clinica; deu errado, o
// texto do servidor num aviso.
export function EntrarNaClinica({ clinicId }: { clinicId: string }) {
  const [pendente, startTransition] = useTransition();
  return (
    <Button
      disabled={pendente}
      onClick={() =>
        startTransition(async () => {
          const resultado = await entrarNaClinicaAction({ clinicId });
          if (resultado && !resultado.ok) {
            toast.error(resultado.error);
          }
        })
      }
    >
      <LogIn aria-hidden />
      {pendente ? TEXTOS_DO_PAINEL.entrando : TEXTOS_DO_PAINEL.entrarNaClinica}
    </Button>
  );
}
