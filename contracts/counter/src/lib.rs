#![no_std]
//! Counter template: a shared counter owned by the player who deployed it.
//!
//! Constructor arguments are the owner, the initial value and the step added
//! by each increment. Both `increment` and `reset` require the owner's
//! authorization; `get` is read-only.

use soroban_sdk::{contract, contracterror, contractimpl, contracttype, Address, Env};

#[contracttype]
#[derive(Clone)]
enum DataKey {
    Owner,
    InitialValue,
    Step,
    Value,
}

#[contracterror]
#[derive(Copy, Clone, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum CounterError {
    InvalidInitialValue = 1,
    InvalidStep = 2,
    NotInitialized = 3,
    Overflow = 4,
}

#[contract]
pub struct Counter;

#[contractimpl]
impl Counter {
    pub fn __constructor(
        env: Env,
        owner: Address,
        initial_value: i128,
        step: i128,
    ) -> Result<(), CounterError> {
        if initial_value < 0 {
            return Err(CounterError::InvalidInitialValue);
        }
        if step <= 0 {
            return Err(CounterError::InvalidStep);
        }
        env.storage().instance().set(&DataKey::Owner, &owner);
        env.storage()
            .instance()
            .set(&DataKey::InitialValue, &initial_value);
        env.storage().instance().set(&DataKey::Step, &step);
        env.storage().instance().set(&DataKey::Value, &initial_value);
        Ok(())
    }

    pub fn increment(env: Env) -> Result<i128, CounterError> {
        let owner = owner(&env)?;
        owner.require_auth();
        let step: i128 = env.storage().instance().get(&DataKey::Step).unwrap_or(1);
        let current: i128 = env.storage().instance().get(&DataKey::Value).unwrap_or(0);
        let next = current.checked_add(step).ok_or(CounterError::Overflow)?;
        env.storage().instance().set(&DataKey::Value, &next);
        Ok(next)
    }

    pub fn reset(env: Env) -> Result<i128, CounterError> {
        let owner = owner(&env)?;
        owner.require_auth();
        let initial: i128 = env
            .storage()
            .instance()
            .get(&DataKey::InitialValue)
            .unwrap_or(0);
        env.storage().instance().set(&DataKey::Value, &initial);
        Ok(initial)
    }

    pub fn get(env: Env) -> i128 {
        env.storage().instance().get(&DataKey::Value).unwrap_or(0)
    }
}

fn owner(env: &Env) -> Result<Address, CounterError> {
    env.storage()
        .instance()
        .get(&DataKey::Owner)
        .ok_or(CounterError::NotInitialized)
}

#[cfg(test)]
mod test;
