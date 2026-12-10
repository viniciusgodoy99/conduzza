import { criarClienteDoConceive } from "./conceive";
import type {
  ClienteDaAgendaExterna,
  CredenciaisDaAgenda,
  OpcoesDoCliente,
} from "./provider";
import { criarClienteDoQuarkClinic } from "./quarkclinic";

/** O cliente do sistema da credencial. Somar um sistema e somar um caso aqui. */
export function criarClienteDaAgenda(
  credenciais: CredenciaisDaAgenda,
  opcoes: OpcoesDoCliente = {},
): ClienteDaAgendaExterna {
  switch (credenciais.sistema) {
    case "quarkclinic":
      return criarClienteDoQuarkClinic(credenciais, opcoes);
    case "conceive":
      return criarClienteDoConceive(credenciais, opcoes);
  }
}
