/*
 * Conduzza: rastreio da origem da visita no site da clinica (v1).
 * Uso: <script src="https://<sistema>/rastreio/v1.js" data-chave="<chave>"
 *        referrerpolicy="no-referrer" async></script>
 * So age em visita que chega com sinal na URL: anuncio do Google (gclid e
 * afins), anuncio da Meta (fbclid, cz_anuncio) ou UTM. Ao carregar, busca as
 * frases da clinica. No clique do link do WhatsApp, acrescenta um codigo ao
 * texto (" [#K7Q2MX]"; sem texto pronto, antes vai uma das frases, sorteada)
 * e avisa o sistema. Nunca impede o link, nunca guarda IP, pagina ou dado de
 * quem visita. Os sinais ficam no navegador de quem visita por 7 dias
 * (decisao do dono de 17/11/2026): quem fecha a aba e volta continua com a
 * origem.
 * Regras espelhadas em lib/domain/rastreio-do-site.ts (o teste confere).
 */
/* eslint-disable @typescript-eslint/no-unused-vars -- catch (e) em vez de
   catch {}: navegador antigo nao entende o catch sem variavel. */
(function () {
  "use strict";
  try {
    var ALFABETO = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
    var FRASE_PADRAO =
      "Ol\u00e1! Vim pelo site e gostaria de agendar uma consulta.";
    // Fora da frase: quebra de linha, controle, colchete e cerquilha.
    var PROIBIDO = /[\u0000-\u001f\u007f-\u009f\u2028\u2029[\]#]/;
    var PAR = /[\uD800-\uDBFF][\uDC00-\uDFFF]/g;
    var ID = /^[A-Za-z0-9._~+\/=-]{1,512}$/;
    var NUMERO = /^[0-9]{1,20}$/;
    var UTM = /^[^\u0000-\u001f\u007f-\u009f\u2028\u2029]{1,100}$/;
    var FORMATOS = {
      gclid: ID,
      gbraid: ID,
      wbraid: ID,
      gad_source: /^[A-Za-z0-9_-]{1,32}$/,
      gad_campaignid: NUMERO,
      cz_campanha: NUMERO,
      cz_grupo: NUMERO,
      fbclid: ID,
      cz_anuncio: NUMERO,
      utm_source: UTM,
      utm_medium: UTM,
      utm_campaign: UTM,
      utm_content: UTM,
      utm_term: UTM,
    };
    // Google, Meta e UTM: a familia que vem na URL substitui a guardada.
    var FAMILIAS = [
      [
        "gclid",
        "gbraid",
        "wbraid",
        "gad_source",
        "gad_campaignid",
        "cz_campanha",
        "cz_grupo",
      ],
      ["fbclid", "cz_anuncio"],
      ["utm_source", "utm_medium", "utm_campaign", "utm_content", "utm_term"],
    ];
    var LINK =
      /^(?:(?:https?:)?\/\/(?:www\.)?(?:wa\.me\/\+?\d*|api\.whatsapp\.com\/send|web\.whatsapp\.com\/send)|whatsapp:\/\/send)\/?(?=[?#]|$)/i;
    var CODIGO_NO_TEXTO = /#[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}/i;

    var script =
      document.currentScript ||
      document.querySelector('script[data-chave][src*="/rastreio/v1.js"]');
    if (!script) return;
    var chave = script.getAttribute("data-chave") || "";
    if (!/^[0-9a-f]{20}$/.test(chave)) return;
    // O sinal guardado e da chave: duas clinicas no mesmo site (mesma origem)
    // nunca levam o anuncio uma da outra.
    var GUARDADO = "conduzza_rastreio_v1_" + chave;
    // Guardado com a hora, vale 7 dias. Sem localStorage (navegador privado,
    // bloqueio), fica no sessionStorage, que dura enquanto a aba esta aberta.
    var PRAZO_DO_SINAL_GUARDADO = 7 * 24 * 60 * 60 * 1000;
    var GUARDAS = ["localStorage", "sessionStorage"];
    var agora = new Date().getTime();
    var destino = new URL("/api/publico/clique", script.src).href;

    var filtrar = function (ler) {
      var sinais = {};
      var algum = false;
      for (var nome in FORMATOS) {
        var valor = ler(nome);
        if (typeof valor === "string" && FORMATOS[nome].test(valor)) {
          sinais[nome] = valor;
          algum = true;
        }
      }
      return algum ? sinais : null;
    };

    var tem = function (objeto, nome) {
      return Object.prototype.hasOwnProperty.call(objeto, nome);
    };
    var busca = new URLSearchParams(window.location.search);
    var daUrl = filtrar(function (nome) {
      return busca.get(nome);
    });
    var guardados = null;
    for (var g = 0; !guardados && g < GUARDAS.length; g++) {
      try {
        var guarda = window[GUARDAS[g]];
        var bruto = JSON.parse(guarda.getItem(GUARDADO) || "null");
        var antigos = bruto && bruto.sinais;
        if (
          antigos &&
          typeof antigos === "object" &&
          typeof bruto.guardado_em === "number" &&
          Math.abs(agora - bruto.guardado_em) <= PRAZO_DO_SINAL_GUARDADO
        ) {
          guardados = filtrar(function (nome) {
            return tem(antigos, nome) ? antigos[nome] : null;
          });
          // Outra visita (guardado ha mais de 30 minutos) que chega com sinal
          // novo: o ultimo clique vence, nada do antigo fica.
          if (daUrl && Math.abs(agora - bruto.guardado_em) > 1800000) {
            guardados = null;
            break;
          }
        } else if (bruto) {
          // Fora do prazo ou sem a hora: ignorado e apagado.
          guarda.removeItem(GUARDADO);
        }
      } catch (e) {}
    }
    // Na mesma visita, link interno com UTM nao apaga o clique do anuncio:
    // so a familia que veio na URL troca; as outras ficam como guardadas.
    var sinais = null;
    for (var f = 0; f < FAMILIAS.length; f++) {
      var familia = FAMILIAS[f];
      var fonte = guardados;
      for (var n = 0; daUrl && n < familia.length; n++) {
        if (tem(daUrl, familia[n])) {
          fonte = daUrl;
          break;
        }
      }
      for (var m = 0; fonte && m < familia.length; m++) {
        if (tem(fonte, familia[m])) {
          sinais = sinais || {};
          sinais[familia[m]] = fonte[familia[m]];
        }
      }
    }
    if (daUrl && sinais) {
      var item = JSON.stringify({ guardado_em: agora, sinais: sinais });
      for (g = 0; g < GUARDAS.length; g++) {
        try {
          guarda = window[GUARDAS[g]];
          // Apaga antes: se o novo nao couber, o velho nao vence o novo.
          guarda.removeItem(GUARDADO);
          guarda.setItem(GUARDADO, item);
          break;
        } catch (e) {}
      }
    }
    // Sem sinal nenhum: nada de ouvinte, nada de aviso, nada de busca.
    if (!sinais) return;

    // As frases da clinica, buscadas uma vez, sem cookie e sem referrer.
    // Falhou, demorou ou veio fora da regra: fica a frase de fabrica.
    var frases = [FRASE_PADRAO];
    var fraseValida = function (frase) {
      return (
        typeof frase === "string" &&
        /[^ ]/.test(frase) &&
        frase.replace(PAR, "_").length <= 300 &&
        !PROIBIDO.test(frase)
      );
    };
    try {
      var opcoes = {
        method: "GET",
        credentials: "omit",
        referrerPolicy: "no-referrer",
      };
      if (typeof AbortController === "function") {
        var controle = new AbortController();
        opcoes.signal = controle.signal;
        setTimeout(function () {
          try {
            controle.abort();
          } catch (e) {}
        }, 4000);
      }
      fetch(new URL("/api/publico/rastreio/" + chave, script.src).href, opcoes)
        .then(function (resposta) {
          return resposta.status === 200 ? resposta.json() : null;
        })
        .then(function (corpo) {
          var lista = corpo && typeof corpo === "object" ? corpo.frases : null;
          if (!Array.isArray(lista) || lista.length < 1 || lista.length > 5)
            return;
          for (var i = 0; i < lista.length; i++) {
            if (!fraseValida(lista[i])) return;
          }
          frases = lista.slice();
        })
        .catch(function () {});
    } catch (e) {}

    // 256 nao divide por 3 nem por 5: byte de `limite` para cima e descartado.
    var sortear = function () {
      if (frases.length < 2) return frases[0];
      var limite = 256 - (256 % frases.length);
      var byte = new Uint8Array(1);
      for (var i = 0; i < 32; i++) {
        window.crypto.getRandomValues(byte);
        if (byte[0] < limite) return frases[byte[0] % frases.length];
      }
      return frases[0];
    };

    var gerarCodigo = function () {
      var codigo = "";
      var bytes = new Uint8Array(16);
      while (codigo.length < 6) {
        window.crypto.getRandomValues(bytes);
        for (var i = 0; i < bytes.length && codigo.length < 6; i++) {
          // 248 = 31 * 8: descarta o resto para nao viciar o sorteio.
          if (bytes[i] < 248) codigo += ALFABETO.charAt(bytes[i] % 31);
        }
      }
      return codigo;
    };

    var decodificar = function (valor) {
      try {
        return decodeURIComponent(valor.replace(/\+/g, " "));
      } catch (e) {
        return null;
      }
    };

    // O texto da clinica fica como estava: o sufixo vai colado no valor bruto.
    var comCodigo = function (href, codigo, frase) {
      href = href.trim();
      var inicio = LINK.exec(href);
      if (!inicio) return null;
      var base = inicio[0];
      var cauda = href.slice(base.length);
      var posHash = cauda.indexOf("#");
      var hash = posHash >= 0 ? cauda.slice(posHash) : "";
      var query = posHash >= 0 ? cauda.slice(0, posHash) : cauda;
      var partes = query.length > 1 ? query.slice(1).split("&") : [];
      var sufixo = " [#" + codigo + "]";
      var textoNovo = "text=" + encodeURIComponent(frase + sufixo);
      var achou = false;
      for (var i = 0; i < partes.length; i++) {
        var igual = partes[i].indexOf("=");
        var nome = igual >= 0 ? partes[i].slice(0, igual) : partes[i];
        if (decodificar(nome) !== "text") continue;
        var bruto = igual >= 0 ? partes[i].slice(igual + 1) : "";
        var texto = decodificar(bruto);
        if (texto === null || CODIGO_NO_TEXTO.test(texto)) return null;
        partes[i] =
          texto.trim() === ""
            ? textoNovo
            : nome + "=" + bruto + encodeURIComponent(sufixo);
        achou = true;
        break;
      }
      if (!achou) partes.push(textoNovo);
      return base + "?" + partes.join("&") + hash;
    };

    var avisar = function (codigo) {
      var corpo = { chave: chave, codigo: codigo };
      for (var nome in sinais) {
        if (tem(sinais, nome)) corpo[nome] = sinais[nome];
      }
      var texto = JSON.stringify(corpo);
      try {
        if (navigator.sendBeacon && navigator.sendBeacon(destino, texto))
          return;
      } catch (e) {}
      try {
        fetch(destino, {
          method: "POST",
          body: texto,
          mode: "no-cors",
          credentials: "omit",
          keepalive: true,
        }).catch(function () {});
      } catch (e) {}
    };

    var acharLink = function (evento) {
      var caminho =
        typeof evento.composedPath === "function" ? evento.composedPath() : [];
      if (!caminho.length) {
        for (var no = evento.target; no; no = no.parentNode) caminho.push(no);
      }
      for (var i = 0; i < caminho.length; i++) {
        var el = caminho[i];
        if (
          el &&
          typeof el.tagName === "string" &&
          el.tagName.toUpperCase() === "A" &&
          typeof el.getAttribute === "function" &&
          el.getAttribute("href")
        ) {
          return el;
        }
      }
      return null;
    };

    var aplicados = typeof WeakMap === "function" ? new WeakMap() : null;

    var aoClicar = function (evento) {
      try {
        if (evento.type === "auxclick" && evento.button !== 1) return;
        var link = acharLink(evento);
        if (!link) return;
        var atual = link.getAttribute("href");
        var anterior = aplicados && aplicados.get(link);
        var original =
          anterior && anterior.aplicado === atual ? anterior.original : atual;
        var codigo = gerarCodigo();
        var novo = comCodigo(original, codigo, sortear());
        if (!novo) return;
        link.setAttribute("href", novo);
        if (aplicados)
          aplicados.set(link, { original: original, aplicado: novo });
        avisar(codigo);
        // Devolve o link original depois: copiar o endereco nao leva o codigo.
        setTimeout(function () {
          try {
            if (link.getAttribute("href") === novo)
              link.setAttribute("href", original);
          } catch (e) {}
        }, 1500);
      } catch (e) {}
    };

    document.addEventListener("click", aoClicar, true);
    document.addEventListener("auxclick", aoClicar, true);
  } catch (e) {}
})();
