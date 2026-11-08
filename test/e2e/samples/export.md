---
title: Export sample
---

# Export sample

A paragraph with **bold**, *italic*, ~~struck~~, `inline code`, a [link](https://example.com/docs) and a Bengali line: বাংলা অনুচ্ছেদ।

![Tiny red square](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==)

## Lists

- Fruit
  - Apple
  - Pear
    - Green pear
- Vegetables

1. First step
2. Second step
   1. Inner step

## Table

| Name | Quantity | Price |
| :--- | :---: | ---: |
| Apple | 3 | 1.20 |
| Pear | 5 | 2.40 |

## Code

```js
// Adds two numbers
function add(a, b) {
  return a + b;
}
```

> A quoted remark that should keep its bar.

---

## Graphviz

```dot
digraph G { rankdir=LR; Start -> Render -> Done; Render -> Fail [label="error"]; }
```

## Mermaid

```mermaid
flowchart LR
    A[Start] --> B[Finish]
```

## PlantUML

```plantuml
@startuml
Alice -> Bob: Hello
@enduml
```

## Closing

Last paragraph with maths $x^2 + y^2 = z^2$.
