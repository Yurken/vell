//! Closed mathematical grammar. Only literal ASCII atoms and named, fixed-arity
//! commands are admitted. Even their operands must be complete balanced groups.
use std::{collections::HashMap, sync::LazyLock};

pub(super) static MACROS: LazyLock<HashMap<&'static str, usize>> = LazyLock::new(|| {
    let mut commands = HashMap::new();
    for row in include_str!("../../src/features/writing/texMacros.txt").lines() {
        let mut fields = row.split_ascii_whitespace();
        let count = fields.next().unwrap().parse().unwrap();
        for name in fields {
            commands.insert(name, count);
        }
    }
    commands
});

struct Parser<'a>(&'a str);

impl Parser<'_> {
    fn spaces(&mut self) {
        self.0 = self.0.trim_start_matches(' ');
    }

    fn take(&mut self) -> Option<u8> {
        let first = *self.0.as_bytes().first()?;
        self.0 = &self.0[1..];
        Some(first)
    }

    fn group(&mut self, depth: u8) -> bool {
        self.spaces();
        depth <= 8
            && self.take() == Some(b'{')
            && self.expression(depth)
            && self.take() == Some(b'}')
    }

    fn atom(&mut self, depth: u8) -> bool {
        self.spaces();
        if self.0.starts_with('{') {
            return self.group(depth + 1);
        }
        let Some(c) = self.take() else { return false };
        if c != b'\\' {
            return c.is_ascii_alphanumeric() || b"+*/=.,:;!()[]|<>-".contains(&c);
        }
        let end = self.0.bytes().take_while(u8::is_ascii_alphabetic).count();
        if end == 0 {
            return self.take().is_some_and(|x| b",;!%".contains(&x));
        }
        let (name, rest) = self.0.split_at(end);
        self.0 = rest;
        let Some(&arity) = MACROS.get(name) else {
            return false;
        };
        (0..arity).all(|_| self.group(depth + 1))
    }

    fn expression(&mut self, depth: u8) -> bool {
        let mut any = false;
        self.spaces();
        while !self.0.is_empty() && !self.0.starts_with('}') {
            if !self.atom(depth) {
                return false;
            }
            any = true;
            self.spaces();
            let mut scripts = 0;
            while let Some(&c @ (b'_' | b'^')) = self.0.as_bytes().first() {
                let flag = if c == b'_' { 1 } else { 2 };
                if scripts & flag != 0 {
                    return false;
                }
                scripts |= flag;
                self.take();
                if !self.atom(depth) {
                    return false;
                }
                self.spaces();
            }
        }
        any
    }
}

pub fn safe(text: &str) -> bool {
    if text.len() > 1024 || !text.bytes().all(|c| (b' '..=b'~').contains(&c)) {
        return false;
    }
    let mut parser = Parser(text);
    parser.expression(0) && parser.0.is_empty()
}
