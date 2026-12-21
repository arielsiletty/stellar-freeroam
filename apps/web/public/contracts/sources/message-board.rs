#![no_std]
//! Message board template: stores a public message of at most 64 bytes.
//!
//! Only the owner can replace the message. `get_message` is read-only.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, String};

const MAX_MESSAGE_BYTES: u32 = 64;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Owner,
    Message,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum MessageBoardError {
    MessageTooLong = 1,
    NotInitialized = 2,
}

#[contract]
pub struct MessageBoard;

#[contractimpl]
impl MessageBoard {
    pub fn __constructor(env: Env, owner: Address, message: String) -> Result<(), MessageBoardError> {
        validate(&message)?;
        env.storage().instance().set(&DataKey::Owner, &owner);
        env.storage().instance().set(&DataKey::Message, &message);
        Ok(())
    }

    pub fn set_message(env: Env, message: String) -> Result<String, MessageBoardError> {
        let owner = require_owner(&env)?;
        owner.require_auth();
        validate(&message)?;
        env.storage().instance().set(&DataKey::Message, &message);
        Ok(message)
    }

    pub fn get_message(env: Env) -> String {
        env.storage()
            .instance()
            .get(&DataKey::Message)
            .unwrap_or_else(|| String::from_str(&env, ""))
    }
}

fn validate(message: &String) -> Result<(), MessageBoardError> {
    if message.len() > MAX_MESSAGE_BYTES {
        return Err(MessageBoardError::MessageTooLong);
    }
    Ok(())
}

fn require_owner(env: &Env) -> Result<Address, MessageBoardError> {
    env.storage()
        .instance()
        .get(&DataKey::Owner)
        .ok_or(MessageBoardError::NotInitialized)
}

#[cfg(test)]
mod test;
