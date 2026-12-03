# Prose

First paragraph with a soft
continuation.

Second paragraph with a backslash break\
then an HTML break<br>here and a nonbreaking space A&nbsp;B.

Two trailing spaces  
start this new line.

Before<!-- inline editorial note -->after.

<!--
A multiline editorial note.
-->Visible suffix.

# Headings

# One
## Two
### Three
#### Four
##### Five
###### Six

# Inline formatting

**bold one** and __bold two__
*italic one* and _italic two_
**bold with _italic inside_** and ***both one*** and ___both two___
~~discarded~~ and ==remember==
\*literal stars\*, \_literal underscore\_, \#hash, \`tick, \|pipe, \~tilde
1\. This starts with a number and a period.

# Links and images

[Other sample](formatting-sample.md#this-is-a-heading-2)
[Encoded destination](https://github.com/pcaocn/mdquiet/issues?q=Markdown%20links)
[Angled destination](<https://github.com/pcaocn/mdquiet/issues?q=Markdown links>)
[Reference][guide] and <https://spec.commonmark.org/0.31.2/>

[guide]: https://spec.commonmark.org/0.31.2/

![Editor screenshot](https://raw.githubusercontent.com/pcaocn/mdquiet/c3803037376d9c565a233fc7592be6162b773d75/docs/images/rich-after.png)

# Quotes and lists

> First quote line
continued here.
> > Nested quote

- dash

* star

+ plus
  - [x] reviewed
  - [ ] pending
    - [ ] nested subtask

3. third
1. fourth
   - nested bullet
     1. inner ordered

1) first parenthesis
2) second parenthesis

# Thematic breaks

***

****

---

----

___

____

* * *

- - -

_ _ _

# Code

A `literal` and a span with an embedded tick: ``a ` b``.

    indented **literal**

	via a tab

`````js
function readValue() { return "ok"; }
`````

~~~~
```md
# still code
```
~~~~

````md
```js
let inner = true;
```
````

# Tables

Column A | Column B | Column C
:-- | :--: | --:
**one** | _two_ | `three`
[guide](https://example.org) | a\|b | c<br>d
value <!-- hidden -->shown | `a\|b` | end

| Leading | Trailing |
| --- | --- |
| uneven | lengths |
