#![no_std]
//! Lock door template: an owner-controlled door that is closed at deployment.
//!
//! `open` and `close` require the owner's authorization; `is_open` is a
//! read-only check. The door name is stored at deployment for display.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env, String};

const MAX_NAME_BYTES: u32 = 64;

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Owner,
    DoorName,
    IsOpen,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum LockDoorError {
    EmptyName = 1,
    NameTooLong = 2,
    NotInitialized = 3,
}

#[contract]
pub struct LockDoor;

#[contractimpl]
impl LockDoor {
    pub fn __constructor(env: Env, owner: Address, door_name: String) -> Result<(), LockDoorError> {
        let len = door_name.len();
        if len == 0 {
            return Err(LockDoorError::EmptyName);
        }
        if len > MAX_NAME_BYTES {
            return Err(LockDoorError::NameTooLong);
        }
        env.storage().instance().set(&DataKey::Owner, &owner);
        env.storage().instance().set(&DataKey::DoorName, &door_name);
        env.storage().instance().set(&DataKey::IsOpen, &false);
        Ok(())
    }

    pub fn open(env: Env) -> Result<bool, LockDoorError> {
        require_owner(&env)?;
        env.storage().instance().set(&DataKey::IsOpen, &true);
        Ok(true)
    }

    pub fn close(env: Env) -> Result<bool, LockDoorError> {
        require_owner(&env)?;
        env.storage().instance().set(&DataKey::IsOpen, &false);
        Ok(false)
    }

    pub fn is_open(env: Env) -> bool {
        env.storage()
            .instance()
            .get(&DataKey::IsOpen)
            .unwrap_or(false)
    }

    pub fn get_door_name(env: Env) -> Result<String, LockDoorError> {
        env.storage()
            .instance()
            .get(&DataKey::DoorName)
            .ok_or(LockDoorError::NotInitialized)
    }
}

fn require_owner(env: &Env) -> Result<Address, LockDoorError> {
    let owner: Address = env
        .storage()
        .instance()
        .get(&DataKey::Owner)
        .ok_or(LockDoorError::NotInitialized)?;
    owner.require_auth();
    Ok(owner)
}

#[cfg(test)]
mod test;
