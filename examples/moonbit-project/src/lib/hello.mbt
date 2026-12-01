///|
pub fn hello() -> String {
  "Hello, Moonbit!"
}

///|
pub fn add(x : Int32, y : Int32) -> Int32 {
  x + y
}

///|
#derive(Show)
pub struct User {
  name : String
  age : Int32
}

///|
pub fn create_user(name : String, age : Int32) -> User {
  { name, age, }
}
