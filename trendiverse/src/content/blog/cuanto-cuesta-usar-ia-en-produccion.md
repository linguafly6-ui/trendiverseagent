---
title: "Cuánto cuesta de verdad poner IA en producción"
description: "Los precios por token engañan. Lo que decide tu margen es cuántas llamadas hace el agente por turno y qué modelo usas para cada tarea."
date: 2026-11-27
tag: "Costes"
readingTime: 7
---

Casi todo el mundo calcula el coste de un producto de IA multiplicando tokens por precio. Y casi todo el mundo se equivoca, porque olvida dos cosas: las llamadas internas y la elección de modelo.

## El error de cálculo

Un turno de agente no es una llamada al modelo. Es un bucle:

1. El modelo lee el mensaje y decide usar una herramienta.
2. Se ejecuta la herramienta.
3. El modelo lee el resultado y decide si necesita otra.
4. Cuando termina, responde.

Con cuatro herramientas y una tarea de dos pasos, ese turno son tres o cuatro llamadas. Si calculaste el coste con una, tu estimación se queda corta por un factor de tres.

## La palanca que casi nadie usa

No todas las llamadas necesitan el modelo más caro. La mayoría de las tareas de un agente son mecánicas:

- Clasificar la intención del usuario.
- Decidir qué herramienta usar.
- Resumir un resultado largo.
- Formatear la respuesta.

Eso lo hace un modelo pequeño por una fracción del precio. El modelo grande solo entra en el razonamiento final.

> Regla práctica: modelo pequeño para decidir, modelo grande para razonar.

## Dónde se va el dinero de verdad

En el contexto que arrastras. Cada turno reenvía el historial completo y los esquemas de todas las herramientas. Un agente con diez herramientas paga ese peaje en cada llamada, aunque el usuario solo escriba «hola».

Dos medidas que lo bajan a la mitad:

- **Podar el historial**: enviar solo los últimos turnos y un resumen de lo anterior.
- **Recortar herramientas**: si una tool no se usa nunca, sobra y cuesta dinero.

## Cómo medirlo

No estimes: mide. Registra por turno el modelo usado, los tokens de entrada y de salida, y el coste resultante. Al cabo de una semana sabrás cuál es tu coste real por usuario activo, y con eso puedes fijar precio sin adivinar.

Si no mides, estás vendiendo a ciegas.
