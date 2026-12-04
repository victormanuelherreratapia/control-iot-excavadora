"""Pruebas con JSON sintético: ninguna respuesta inválida debe generar un comando.
Ejecutar:  python -m unittest discover -s tests -v
"""
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from reglas import validar, guardas_transcripcion, instruccion, normalizar  # noqa: E402

CAT = {"AVANZAR", "RETROCEDER", "GIRAR_IZQUIERDA", "GIRAR_DERECHA", "SUBIR_BRAZO", "BAJAR_BRAZO",
       "ABRIR_PALA", "CERRAR_PALA", "DETENER", "SONIDO", "LED", "DEMO_CONTROL"}


def ok(codigo="AVANZAR", trans="avanza", dur=700):
    return {"valido": True, "transcripcion": trans, "codigo": codigo, "duracion_ms": dur}


class Validacion(unittest.TestCase):
    def test_propuesta_valida(self):
        r = validar(ok("SUBIR_BRAZO", "levanta la pala"), CAT)
        self.assertTrue(r["valido"])
        self.assertEqual(r["codigo"], "SUBIR_BRAZO")

    def test_codigo_desconocido_o_inventado(self):
        self.assertFalse(validar(ok("SUBIR_PALA"), CAT)["valido"])
        self.assertFalse(validar(ok("VOLAR"), CAT)["valido"])

    def test_codigo_fuera_de_la_voz(self):
        self.assertFalse(validar(ok("DEMO_CONTROL", "haz la demo"), CAT)["valido"])

    def test_duracion_negativa_excesiva_o_tipo(self):
        for d in (-5, 0, 499, 1001, 99999, "700", 700.5, True, None):
            self.assertFalse(validar(ok(dur=d), CAT)["valido"], d)

    def test_tipos_erroneos(self):
        self.assertFalse(validar("texto", CAT)["valido"])
        self.assertFalse(validar(None, CAT)["valido"])
        self.assertFalse(validar({**ok(), "valido": "true"}, CAT)["valido"])
        self.assertFalse(validar({**ok(), "codigo": 1}, CAT)["valido"])
        self.assertFalse(validar({**ok(), "transcripcion": None}, CAT)["valido"])

    def test_negacion(self):
        self.assertFalse(validar(ok(trans="no avances"), CAT)["valido"])
        self.assertFalse(validar(ok(trans="nunca subas la pala", codigo="SUBIR_BRAZO"), CAT)["valido"])

    def test_orden_multiple(self):
        self.assertFalse(validar(ok(trans="avanza y gira a la derecha"), CAT)["valido"])
        self.assertFalse(validar(ok(trans="avanza, luego retrocede"), CAT)["valido"])

    def test_silencio(self):
        self.assertFalse(validar(ok(trans=""), CAT)["valido"])
        self.assertFalse(validar(ok(trans="  ."), CAT)["valido"])

    def test_texto_peligroso(self):
        self.assertFalse(validar(ok(trans="avanza /api/v1/movimientos"), CAT)["valido"])
        self.assertFalse(validar(ok(trans="drop table usuarios"), CAT)["valido"])

    def test_ia_rechaza(self):
        r = validar({"valido": False, "transcripcion": "hola cómo estás", "codigo": None, "duracion_ms": 0, "motivo": "conversación"}, CAT)
        self.assertFalse(r["valido"])
        self.assertIsNone(r["codigo"])

    def test_catalogo_de_la_unidad(self):
        self.assertFalse(validar(ok("LED", "prende la luz"), {"AVANZAR", "DETENER"})["valido"])

    def test_acentos_y_signos(self):
        self.assertEqual(normalizar("¡Detén la Excavadora!"), "deten la excavadora")
        self.assertIsNone(guardas_transcripcion("¡Retrocede!"))

    def test_instruccion_solo_codigos_reales(self):
        txt = instruccion({"AVANZAR", "DETENER", "DEMO_CONTROL"})
        self.assertIn('"AVANZAR"', txt)
        self.assertNotIn("DEMO_CONTROL", txt)
        self.assertNotIn('"LED"', txt)


if __name__ == "__main__":
    unittest.main()
